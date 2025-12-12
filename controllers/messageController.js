import Message from '../models/Message.js';
import Conversation from '../models/Conversation.js';

const sanitizeText = (text) => {
  if (typeof text !== 'string') return '';
  return text.replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
};

// Get messages for a conversation with pagination
export const getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { limit = 50, beforeDate, skip = 0 } = req.query;
    
    // Build query - uses compound index (conversation, isDeleted, createdAt)
    const query = { 
      conversation: conversationId,
      isDeleted: { $ne: true }
    };
    
    // If beforeDate is provided, get messages before that date (for cursor-based pagination)
    if (beforeDate) {
      query.createdAt = { $lt: new Date(beforeDate) };
    }
    
    // Parse and cap limit
    const limitNum = Math.min(parseInt(limit, 10) || 50, 100);
    const skipNum = parseInt(skip, 10) || 0;
    
    // Optimized query with lean() and minimal field selection
    const messages = await Message.find(query)
      .populate('sender', 'username profilePic displayName avatarDecoration')
      .select('_id sender content attachment type createdAt updatedAt edited editedAt replyTo')
      .sort({ createdAt: -1 })
      .limit(limitNum)
      .skip(skipNum)
      .lean();

    // Populate replyTo for messages that have it (batch populate)
    const messagesWithReply = messages.filter(m => m.replyTo);
    if (messagesWithReply.length > 0) {
      const replyIds = messagesWithReply.map(m => m.replyTo);
      const replies = await Message.find({ _id: { $in: replyIds } })
        .select('_id content sender attachment')
        .populate('sender', 'username displayName avatarDecoration')
        .lean();
      
      const replyMap = new Map(replies.map(r => [r._id.toString(), r]));
      messages.forEach(m => {
        if (m.replyTo) {
          m.replyTo = replyMap.get(m.replyTo.toString()) || null;
        }
      });
    }

    // Reverse to get chronological order (oldest first)
    const sortedMessages = messages.reverse();
    
    // Use estimatedDocumentCount for faster count on large collections
    // Only get exact count if needed for pagination
    const hasMore = messages.length === limitNum;

    res.json({
      messages: sortedMessages,
      hasMore,
      loadedCount: messages.length
    });
  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.error('Error fetching messages:', error);
    }
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
};

// REST fallbacks for delivery/seen updates (idempotent)
export const markDelivered = async (req, res) => {
  try {
    const { messageId } = req.params;
    const msg = await Message.findById(messageId);
    if (!msg) return res.status(404).json({ message: 'Message not found' });
    if (msg.sender.toString() === req.user._id.toString()) return res.status(400).json({ message: 'Cannot deliver own message' });
    msg.setDeliveredFor(req.user._id);
    await msg.save();
    const deliveredAt = msg.delivery.find(d => d.user.toString() === req.user._id.toString())?.deliveredAt;
    req.app.get('io').to(msg.conversation.toString()).emit('message_status_update', {
      conversationId: msg.conversation,
      messageId: msg._id,
      userId: req.user._id,
      deliveredAt
    });
    res.json({ deliveredAt });
  } catch (e) {
    res.status(500).json({ message: 'Failed to mark delivered' });
  }
};

export const markSeen = async (req, res) => {
  try {
    const { messageId } = req.params;
    const msg = await Message.findById(messageId);
    if (!msg) return res.status(404).json({ message: 'Message not found' });
    if (msg.sender.toString() === req.user._id.toString()) return res.status(400).json({ message: 'Cannot see own message' });
    msg.setSeenFor(req.user._id);
    await msg.save();
    const seenAt = msg.delivery.find(d => d.user.toString() === req.user._id.toString())?.seenAt;
    req.app.get('io').to(msg.conversation.toString()).emit('message_status_update', {
      conversationId: msg.conversation,
      messageId: msg._id,
      userId: req.user._id,
      seenAt
    });
    res.json({ seenAt });
  } catch (e) {
    res.status(500).json({ message: 'Failed to mark seen' });
  }
};


// Send text message
export const sendMessage = async (req, res) => {
  try {
    const { conversationId, content } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ message: 'Message content is required' });
    }

    // Check blocking status
    const conv = await Conversation.findById(conversationId).populate('participants', 'blockedUsers');
    if (!conv) return res.status(404).json({ message: 'Conversation not found' });

    const senderId = req.user._id.toString();
    const other = conv.participants.find(p => p._id.toString() !== senderId);
    const otherId = other?._id?.toString();

    const otherBlockedSender = other?.blockedUsers?.some(id => id.toString() === senderId);
    const senderBlockedOther = conv.participants.find(p => p._id.toString() === senderId)?.blockedUsers?.some(id => id.toString() === otherId);

    if (otherBlockedSender) {
      return res.status(403).json({ message: 'You cannot message this user' });
    }
    
    if (senderBlockedOther) {
      return res.status(403).json({ message: 'You have blocked this user. Unblock them to send messages.' });
    }

    const message = await Message.create({
      conversation: conversationId,
      sender: req.user._id,
      content: content.trim()
    });

    await message.populate('sender', 'username profilePic displayName avatarDecoration');

    // Update conversation
    await Conversation.findByIdAndUpdate(
      conversationId,
      {
        lastMessage: message._id,
        updatedAt: new Date()
      }
    );

    res.status(201).json(message);
  } catch (error) {
    console.error('Error sending message:', error);
    res.status(500).json({ error: 'Failed to send message' });
  }
};

export const editMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { content, version } = req.body; // Accept version for conflict detection

    if (!content || !content.trim()) {
      return res.status(400).json({ message: 'Message content is required' });
    }

    const message = await Message.findById(messageId).populate('sender', 'username profilePic displayName avatarDecoration');
    if (!message) {
      return res.status(404).json({ message: 'Message not found' });
    }

    // Check if message is deleted
    if (message.isDeleted) {
      return res.status(400).json({ message: 'Cannot edit deleted message' });
    }

    // Only sender can edit
    if (message.sender._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'You can only edit your own messages' });
    }

    // Disallow editing if it's a pure file message with empty content
    const isFileOnly = message.attachment && (!message.content || !message.content.trim());
    if (isFileOnly) {
      return res.status(400).json({ message: 'Cannot edit file-only messages' });
    }

    // Conflict detection: if version provided and doesn't match, there's a conflict
    if (version !== undefined && message.version !== version) {
      return res.status(409).json({ 
        message: 'Message was edited by another user. Please refresh and try again.',
        currentVersion: message.version,
        currentContent: message.content
      });
    }

    const sanitized = sanitizeText(content.trim());

    // Store original content if this is the first edit
    if (!message.originalContent && message.content) {
      message.originalContent = message.content;
    }

    // Update content (pre-save hook will handle version and edit history)
    message.content = sanitized;
    await message.save();

    await message.populate('sender', 'username profilePic displayName avatarDecoration');

    // Update conversation timestamps if last message
    const conversation = await Conversation.findById(message.conversation);
    if (conversation && conversation.lastMessage?.toString() === message._id.toString()) {
      await Conversation.findByIdAndUpdate(message.conversation, { updatedAt: new Date() });
    }

    // Emit socket event with version info
    req.app.get('io').to(message.conversation.toString()).emit('message_edited', {
      ...message.toObject(),
      version: message.version
    });

    return res.json({
      ...message.toObject(),
      version: message.version
    });
  } catch (error) {
    console.error('❌ Error editing message:', error);
    return res.status(500).json({ message: 'Failed to edit message' });
  }
};

export const deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const userId = req.user._id;

    console.log('🗑️ Delete message request:', { messageId, userId });

    // Find the message (including soft-deleted ones for admin recovery)
    const message = await Message.findById(messageId)
      .populate('conversation')
      .populate('sender');

    if (!message) {
      return res.status(404).json({
        message: 'Message not found'
      });
    }

    // Check if already deleted
    if (message.isDeleted) {
      return res.status(200).json({
        status: 'success',
        message: 'Message already deleted',
        deletedMessageId: message._id
      });
    }

    // Check if user is the sender or has admin rights
    const isSender = message.sender._id.toString() === userId.toString();
    const isAdmin = req.user.role === 'admin';

    if (!isSender && !isAdmin) {
      return res.status(403).json({
        message: 'You can only delete your own messages'
      });
    }

    // Soft delete the message
    message.isDeleted = true;
    message.deletedAt = new Date();
    message.deletedBy = userId;
    await message.save();

    console.log('✅ Message soft deleted successfully:', messageId);

    // Find the new last message for this conversation (excluding deleted)
    const newLastMessage = await Message.findOne({ 
      conversation: message.conversation._id,
      isDeleted: { $ne: true }
    })
      .sort({ createdAt: -1 });

    // Update the conversation with the new last message
    await Conversation.findByIdAndUpdate(
      message.conversation._id,
      {
        lastMessage: newLastMessage ? newLastMessage._id : null,
        updatedAt: new Date()
      }
    );

    // Emit socket event to notify all participants
    req.app.get('io').to(message.conversation._id.toString()).emit('message_deleted', {
      messageId: message._id,
      conversationId: message.conversation._id,
      deletedBy: userId,
      newLastMessage: newLastMessage,
      deletedAt: message.deletedAt
    });

    res.status(200).json({
      status: 'success',
      message: 'Message deleted successfully',
      deletedMessageId: message._id,
      newLastMessage: newLastMessage
    });

  } catch (error) {
    console.error('❌ Error deleting message:', error);
    res.status(500).json({
      message: 'Error deleting message',
      error: error.message
    });
  }
};

// Upload file message (this is now handled in upload.js routes)
export const uploadFileMessage = async (req, res) => {
  try {
    const { conversationId } = req.body;
    
    if (!req.file) {
      return res.status(400).json({ message: 'No file provided' });
    }

    // This function is now redundant since we handle it in upload.js
    // Keeping it for backward compatibility
    res.status(400).json({ message: 'Use /api/upload/messages endpoint for file uploads' });
  } catch (error) {
    console.error('Error uploading file message:', error);
    res.status(500).json({ error: error.message });
  }
};

// Export all functions
export default {
  getMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  uploadFileMessage
};