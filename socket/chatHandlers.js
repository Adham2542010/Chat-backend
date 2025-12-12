import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';

// Batch processor for database operations
class BatchProcessor {
  constructor(processFn, delay = 50, maxBatchSize = 100) {
    this.queue = [];
    this.processFn = processFn;
    this.delay = delay;
    this.maxBatchSize = maxBatchSize;
    this.timer = null;
  }

  add(item) {
    this.queue.push(item);
    
    if (this.queue.length >= this.maxBatchSize) {
      this.flush();
    } else if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.delay);
    }
  }

  async flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (this.queue.length === 0) return;

    const batch = this.queue.splice(0, this.maxBatchSize);
    try {
      await this.processFn(batch);
    } catch (error) {
      console.error('Batch processing error:', error);
    }
  }
}

const chatHandlers = (io, socket) => {
  const typingTimeouts = new Map();
  
  // Batch processor for seen status updates
  const seenBatchProcessor = new BatchProcessor(async (batch) => {
    // Group by conversation for efficient updates
    const byConversation = new Map();
    batch.forEach(({ conversationId, messageId, userId }) => {
      if (!byConversation.has(conversationId)) {
        byConversation.set(conversationId, []);
      }
      byConversation.get(conversationId).push({ messageId, userId });
    });

    for (const [conversationId, items] of byConversation) {
      const messageIds = [...new Set(items.map(i => i.messageId))];
      const userId = items[0].userId;

      try {
        // Bulk update using MongoDB's bulkWrite for better performance
        const seenAt = new Date();
        await Message.bulkWrite(
          messageIds.map(messageId => ({
            updateOne: {
              filter: { 
                _id: messageId,
                'delivery.user': { $ne: userId }
              },
              update: {
                $push: {
                  delivery: { user: userId, deliveredAt: seenAt, seenAt }
                }
              }
            }
          })),
          { ordered: false }
        );

        // Also update existing entries
        await Message.updateMany(
          { 
            _id: { $in: messageIds },
            'delivery.user': userId,
            'delivery.seenAt': { $exists: false }
          },
          {
            $set: { 'delivery.$.seenAt': seenAt }
          }
        );

        // Batch emit status updates
        io.to(conversationId).emit('message_status_batch', {
          conversationId,
          updates: messageIds.map(messageId => ({
            messageId,
            userId,
            seenAt,
            status: 'seen'
          }))
        });
      } catch (error) {
        console.error('Batch seen update error:', error);
      }
    }
  }, 100, 50);

  // Join conversation room
  socket.on('join_conversation', async (conversationId) => {
    socket.join(conversationId);
    if (process.env.NODE_ENV === 'development') {
      console.log(`User ${socket.userId} joined conversation ${conversationId}`);
    }
  });

  // Leave conversation room
  socket.on('leave_conversation', (conversationId) => {
    socket.leave(conversationId);
  });

  // Send message - optimized with parallel operations
  socket.on('send_message', async (data, ack) => {
    try {
      const { conversationId, content, replyTo } = data;

      // Parallel fetch conversation and validate
      const conv = await Conversation.findById(conversationId)
        .populate('participants', 'blockedUsers')
        .lean();
        
      if (!conv) {
        socket.emit('message_error', { code: 404, error: 'Conversation not found' });
        if (ack) ack({ error: 'Conversation not found' });
        return;
      }

      const senderId = socket.userId?.toString();
      const other = conv.participants.find(p => p._id.toString() !== senderId);
      if (other?.blockedUsers?.some(id => id.toString() === senderId)) {
        socket.emit('message_error', { code: 403, error: "You can't message this user" });
        if (ack) ack({ error: "You can't message this user" });
        return;
      }
      
      // Build message data
      const messageData = {
        conversation: conversationId,
        sender: socket.userId,
        content: content || ''
      };

      if (replyTo) {
        messageData.replyTo = replyTo;
      }
      
      // Create message
      const message = await Message.create(messageData);

      // Parallel populate operations
      const populatePromises = [
        message.populate('sender', 'username profilePic displayName avatarDecoration')
      ];
      
      if (message.replyTo) {
        populatePromises.push(
          message.populate({
            path: 'replyTo',
            select: 'content sender attachment',
            populate: { path: 'sender', select: 'username profilePic displayName avatarDecoration' }
          })
        );
      }

      // Update conversation in parallel
      populatePromises.push(
        Conversation.findByIdAndUpdate(conversationId, {
          lastMessage: message._id,
          archived: false,
          archivedAt: undefined,
          archivedBy: undefined,
          updatedAt: new Date()
        })
      );

      await Promise.all(populatePromises);

      const messageObj = message.toObject();
      
      // Acknowledge to sender immediately
      if (ack) {
        ack({ messageId: message._id, message: messageObj });
      }
      
      socket.emit('message:acknowledged', {
        messageId: message._id,
        conversationId,
        message: messageObj
      });
      
      // Broadcast to all in conversation
      io.to(conversationId).emit('new_message', messageObj);

    } catch (error) {
      console.error('Error sending message:', error);
      socket.emit('message_error', { code: 500, error: 'Failed to send message' });
      if (ack) ack({ error: 'Failed to send message' });
    }
  });

  // Message delivered - optimized
  socket.on('message_delivered', async ({ conversationId, messageId }) => {
    try {
      const deliveredAt = new Date();
      
      // Use findOneAndUpdate for atomic operation
      const msg = await Message.findOneAndUpdate(
        { 
          _id: messageId,
          sender: { $ne: socket.userId }
        },
        {
          $addToSet: {
            delivery: { user: socket.userId, deliveredAt }
          }
        },
        { new: true }
      );

      if (!msg) return;

      // Update if entry exists but no deliveredAt
      if (msg.delivery.some(d => d.user.toString() === socket.userId.toString() && !d.deliveredAt)) {
        await Message.updateOne(
          { _id: messageId, 'delivery.user': socket.userId },
          { $set: { 'delivery.$.deliveredAt': deliveredAt } }
        );
      }

      io.to(conversationId).emit('message_status_update', {
        conversationId,
        messageId,
        userId: socket.userId,
        deliveredAt,
        status: 'delivered'
      });
    } catch (e) {
      // Silently ignore errors
    }
  });

  // Message seen - batched for performance
  socket.on('message_seen', async ({ conversationId, messageIds }) => {
    if (!Array.isArray(messageIds) || messageIds.length === 0) return;

    // Add to batch processor
    messageIds.forEach(messageId => {
      seenBatchProcessor.add({
        conversationId,
        messageId,
        userId: socket.userId
      });
    });

    // Also emit individual updates for immediate UI feedback
    const seenAt = new Date();
    messageIds.forEach(messageId => {
      io.to(conversationId).emit('message_status_update', {
        conversationId,
        messageId,
        userId: socket.userId,
        seenAt,
        status: 'seen'
      });
    });
  });

  // Typing indicator - throttled
  const typingThrottle = new Map();
  
  socket.on('typing_start', (conversationId) => {
    const convId = conversationId?.toString?.() || String(conversationId);
    const now = Date.now();
    const lastEmit = typingThrottle.get(convId) || 0;

    // Throttle typing events to max once per 500ms
    if (now - lastEmit < 500) return;
    typingThrottle.set(convId, now);

    socket.to(convId).emit('user_typing', {
      conversationId: convId,
      userId: socket.userId,
      username: socket.username,
      isTyping: true
    });

    // Auto-stop after 3s of inactivity
    if (typingTimeouts.has(convId)) {
      clearTimeout(typingTimeouts.get(convId));
    }
    
    const t = setTimeout(() => {
      socket.to(convId).emit('user_typing', {
        conversationId: convId,
        userId: socket.userId,
        username: socket.username,
        isTyping: false
      });
      typingTimeouts.delete(convId);
      typingThrottle.delete(convId);
    }, 3000);
    
    typingTimeouts.set(convId, t);
  });

  socket.on('typing_stop', (conversationId) => {
    const convId = conversationId?.toString?.() || String(conversationId);
    
    if (typingTimeouts.has(convId)) {
      clearTimeout(typingTimeouts.get(convId));
      typingTimeouts.delete(convId);
    }
    typingThrottle.delete(convId);

    socket.to(convId).emit('user_typing', {
      conversationId: convId,
      userId: socket.userId,
      username: socket.username,
      isTyping: false
    });
  });

  // Cleanup on disconnect
  socket.on('disconnect', () => {
    typingTimeouts.forEach((timeout, convId) => {
      clearTimeout(timeout);
      socket.to(convId).emit('user_typing', {
        conversationId: convId,
        userId: socket.userId,
        username: socket.username,
        isTyping: false
      });
    });
    typingTimeouts.clear();
    typingThrottle.clear();
  });
};

export default chatHandlers;