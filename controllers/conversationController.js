import Conversation from '../models/Conversation.js';
import User from '../models/User.js';
import Message from '../models/Message.js';

export const getOrCreateConversation = async (req, res) => {
  try {
    const { targetUserId } = req.body;
    const currentUserId = req.user.id;

    console.log('🔍 Finding conversation between:', currentUserId, 'and', targetUserId);

    // Check block relationship before creating new conversation
    const currentUser = await User.findById(currentUserId).select('blockedUsers');
    const targetUser = await User.findById(targetUserId).select('blockedUsers');
    
    const iBlockedThem = currentUser?.blockedUsers?.some(id => id.toString() === targetUserId);
    const theyBlockedMe = targetUser?.blockedUsers?.some(id => id.toString() === currentUserId);
    
    // دور إذا فيه محادثة موجودة بين الاتنين
    let conversation = await Conversation.findOne({
      participants: { $all: [currentUserId, targetUserId] },
      isGroup: false
    });

    // If blocked and no existing conversation, don't create one
    if (!conversation && (iBlockedThem || theyBlockedMe)) {
      return res.status(403).json({ 
        message: iBlockedThem ? 'You have blocked this user' : 'This user has blocked you' 
      });
    }

    // إذا مفيش، أنشئ محادثة جديدة
    if (!conversation) {
      console.log('✅ Creating new conversation');
      conversation = await Conversation.create({
        participants: [currentUserId, targetUserId],
        isGroup: false
      });
    }

    // احضر بيانات المشاركين
    await conversation.populate('participants', 'username profilePic isOnline note displayName avatarDecoration lastSeen');
    
    // احضر آخر رسالة إذا كانت موجودة
    if (conversation.lastMessage) {
      await conversation.populate({
        path: 'lastMessage',
        select: '_id content sender createdAt attachment type isDeleted',
        populate: { path: 'sender', select: 'username displayName' }
      });
    }

    // Format response with otherUser (same format as getUserConversations)
    const otherUser = conversation.participants.find(
      p => p._id.toString() !== currentUserId
    );

    res.json({
      _id: conversation._id,
      participants: conversation.participants,
      otherUser: otherUser,
      lastMessage: conversation.lastMessage,
      updatedAt: conversation.updatedAt,
      archived: conversation.archived,
      isGroup: false,
      chatType: 'DIRECT_MESSAGE'
    });
  } catch (error) {
    console.error('❌ Error getting conversation:', error);
    res.status(500).json({ message: 'Error getting conversation' });
  }
};

export const getUserConversations = async (req, res) => {
  try {
    const userId = req.user.id;
    const { archived, limit = 50, skip = 0 } = req.query;

    // Strict filtering: ONLY direct messages (isGroup: false) with explicit archive status
    const filter = {
      participants: userId,
      isGroup: false  // CRITICAL: Only direct messages, never groups
    };

    // Type-specific archive filtering for direct messages only
    if (archived === 'true') {
      filter.archived = true;
    } else {
      filter.archived = { $ne: true };
    }

    const limitNum = Math.min(parseInt(limit, 10) || 50, 100);
    const skipNum = parseInt(skip, 10) || 0;

    // Optimized query with lean() for read-only, limited field selection
    const conversations = await Conversation.find(filter)
      .select('_id participants lastMessage updatedAt archived isGroup')
      .populate('participants', 'username profilePic isOnline displayName avatarDecoration')
      .populate({
        path: 'lastMessage',
        select: '_id content sender createdAt attachment type isDeleted',
        populate: { path: 'sender', select: 'username displayName' }
      })
      .sort({ updatedAt: -1 })
      .limit(limitNum)
      .skip(skipNum)
      .lean();

    // Get total count for pagination (cached query)
    const totalCount = await Conversation.countDocuments(filter);

    const formattedConversations = conversations.map(conv => {
      const otherUser = conv.participants.find(p => p._id.toString() !== userId);
      return {
        _id: conv._id,
        otherUser: otherUser,
        lastMessage: conv.lastMessage,
        updatedAt: conv.updatedAt,
        archived: conv.archived,
        chatType: 'DIRECT_MESSAGE',
        isGroup: false,
        unreadCount: 0
      };
    });

    res.json({
      conversations: formattedConversations,
      hasMore: skipNum + conversations.length < totalCount,
      totalCount
    });
  } catch (error) {
    console.error('❌ Error fetching conversations:', error);
    res.status(500).json({ message: 'Error fetching conversations' });
  }
};

export const archiveConversation = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const conv = await Conversation.findById(id);
    if (!conv) return res.status(404).json({ message: 'Conversation not found' });

    if (!conv.participants.map(p => p.toString()).includes(userId)) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    // Validate chat type consistency
    const chatType = conv.isGroup ? 'GROUP_CHAT' : 'DIRECT_MESSAGE';
    
    conv.archived = true;
    conv.archivedAt = new Date();
    conv.archivedBy = userId;
    await conv.save();

    res.json({ 
      _id: conv._id, 
      archived: true, 
      archivedAt: conv.archivedAt,
      chatType: chatType,
      isGroup: conv.isGroup
    });
  } catch (error) {
    console.error('❌ Error archiving conversation:', error);
    res.status(500).json({ message: 'Error archiving conversation' });
  }
};

export const unarchiveConversation = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const conv = await Conversation.findById(id);
    if (!conv) return res.status(404).json({ message: 'Conversation not found' });

    if (!conv.participants.map(p => p.toString()).includes(userId)) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    // Validate chat type consistency
    const chatType = conv.isGroup ? 'GROUP_CHAT' : 'DIRECT_MESSAGE';

    conv.archived = false;
    conv.archivedAt = undefined;
    conv.archivedBy = undefined;
    await conv.save();

    res.json({ 
      _id: conv._id, 
      archived: false,
      chatType: chatType,
      isGroup: conv.isGroup
    });
  } catch (error) {
    console.error('❌ Error unarchiving conversation:', error);
    res.status(500).json({ message: 'Error unarchiving conversation' });
  }
};

// Get archived direct messages only
export const getArchivedDirectMessages = async (req, res) => {
  try {
    const userId = req.user.id;
    const { limit = 50, skip = 0 } = req.query;

    const filter = {
      participants: userId,
      isGroup: false,  // ONLY direct messages
      archived: true   // ONLY archived
    };

    const limitNum = Math.min(parseInt(limit, 10) || 50, 100);
    const skipNum = parseInt(skip, 10) || 0;

    // Optimized query with lean() for read-only
    const conversations = await Conversation.find(filter)
      .select('_id participants lastMessage updatedAt archived isGroup')
      .populate('participants', 'username profilePic isOnline displayName avatarDecoration')
      .populate({
        path: 'lastMessage',
        select: '_id content sender createdAt attachment type isDeleted',
        populate: { path: 'sender', select: 'username displayName' }
      })
      .sort({ updatedAt: -1 })
      .limit(limitNum)
      .skip(skipNum)
      .lean();

    const totalCount = await Conversation.countDocuments(filter);

    const formattedConversations = conversations.map(conv => {
      const otherUser = conv.participants.find(p => p._id.toString() !== userId);
      return {
        _id: conv._id,
        otherUser: otherUser,
        lastMessage: conv.lastMessage,
        updatedAt: conv.updatedAt,
        archived: conv.archived,
        chatType: 'DIRECT_MESSAGE',
        isGroup: false,
        unreadCount: 0
      };
    });

    res.json({
      conversations: formattedConversations,
      hasMore: skipNum + conversations.length < totalCount,
      totalCount
    });
  } catch (error) {
    console.error('❌ Error fetching archived direct messages:', error);
    res.status(500).json({ message: 'Error fetching archived direct messages' });
  }
};

// Delete a conversation and its messages (for a participant)
export const deleteConversation = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const conv = await Conversation.findById(id);
    if (!conv) return res.status(404).json({ message: 'Conversation not found' });

    // Only allow if the requester is a participant
    if (!conv.participants.map(p => p.toString()).includes(userId)) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    // Delete all messages in this conversation
    await Message.deleteMany({ conversation: id });
    // Delete the conversation itself
    await Conversation.findByIdAndDelete(id);

    res.json({ success: true });
  } catch (error) {
    console.error('❌ Error deleting conversation:', error);
    res.status(500).json({ message: 'Error deleting conversation' });
  }
};