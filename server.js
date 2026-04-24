import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';
import compression from 'compression';

// Ensure upload directories exist (needed on Railway and other cloud platforms)
const uploadDirs = [
  'uploads/profiles',
  'uploads/messages/images',
  'uploads/messages/audios',
  'uploads/messages/files'
];
uploadDirs.forEach(dir => {
  const fullPath = path.join(process.cwd(), dir);
  if (!fs.existsSync(fullPath)) {
    fs.mkdirSync(fullPath, { recursive: true });
    console.log(`📁 Created directory: ${fullPath}`);
  }
});
import { apiLimiter, authLimiter, uploadLimiter, messageLimiter } from './middleware/rateLimiter.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { sanitizeBody, sanitizeString } from './middleware/sanitize.js';

// Helper function for text sanitization (matching messageController)
const sanitizeText = (text) => {
  if (typeof text !== 'string') return '';
  return sanitizeString(text);
};
import adminRoutes from './routes/admin.js';
import uploadProfileRoutes from './routes/uploadProfile.js';

// Import routes
import authRoutes from './routes/auth.js';
import messageRoutes from './routes/messages.js';
import conversationRoutes from './routes/conversations.js';
import userRoutes from './routes/users.js';
import uploadRoutes from './routes/upload.js';
import groupRoutes from './routes/groups.js';
import friendRoutes from './routes/friends.js';

// Import models
import User from './models/User.js';
import Message from './models/Message.js';
import Conversation from './models/Conversation.js';

dotenv.config();

const app = express();
const server = createServer(app);

// Core Middleware
const allowedOrigins = [
  process.env.ORIGIN,                    // main web app (e.g. http://localhost:5173)
  'http://localhost',
  'http://localhost:5000',
  'http://localhost:5173',
  'http://192.168.1.16:5173',
  'http://10.0.2.2:5000',              // Android emulator hitting host backend via special IP
  'http://10.0.2.2',                   // Android emulator without port
  'capacitor://localhost',              // Capacitor native app
  'exp://localhost:8081',              // Expo development
  'exp://192.168.1.16:8081',           // Expo on local network
  'https://chat-app-adham-mostafa-emara-adham-mostafa-emaras-projects.vercel.app', // Vercel (legacy)
  'https://cheery-hummingbird-f04440.netlify.app' // Netlify production frontend
].filter(Boolean);

// Compression middleware (gzip/brotli) - should be early in the middleware stack
app.use(compression({
  level: 6, // Compression level (1-9, 6 is a good balance)
  filter: (req, res) => {
    // Don't compress if client doesn't support it or if it's already compressed
    if (req.headers['x-no-compression']) {
      return false;
    }
    // Use compression for all text-based responses
    return compression.filter(req, res);
  },
  threshold: 1024, // Only compress responses larger than 1KB
}));

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true); // allow Postman / curl / same-origin
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    console.warn('❌ CORS blocked origin:', origin);
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Input sanitization middleware
app.use(sanitizeBody);

// Apply rate limiting
app.use('/api/', apiLimiter);
app.use('/api/auth', authLimiter);
app.use('/api/upload', uploadLimiter);
app.use('/api/messages', messageLimiter);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/messages', messageRoutes); 
app.use('/api/conversations', conversationRoutes);
app.use('/api/users', userRoutes);
app.use('/api/upload', uploadRoutes); 
app.use('/api/admin', adminRoutes);
app.use('/api/upload', uploadProfileRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/friends', friendRoutes);

// Serve static files from uploads directory with optimized caching
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads'), {
  maxAge: process.env.NODE_ENV === 'production' ? '1y' : '1h', // Cache for 1 year in production, 1 hour in dev
  etag: true, // Enable ETag for better caching
  lastModified: true, // Enable Last-Modified headers
  setHeaders: (res, filePath) => {
    // Set appropriate cache headers based on file type
    if (filePath.match(/\.(jpg|jpeg|png|gif|webp|avif|svg)$/i)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // 1 year for images
    } else if (filePath.match(/\.(mp4|webm|mov)$/i)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // 1 year for videos
    } else if (filePath.match(/\.(mp3|m4a|wav|ogg)$/i)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // 1 year for audio
    } else {
      res.setHeader('Cache-Control', 'public, max-age=86400'); // 1 day for other files
    }
  }
}));

// Socket.io setup with optimized configuration for real-time performance
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  },
  // Performance optimizations
  pingTimeout: 60000, // 60 seconds before considering connection dead
  pingInterval: 25000, // Ping every 25 seconds
  upgradeTimeout: 30000, // Time to upgrade from polling to websocket
  transports: ['websocket', 'polling'], // Prefer websocket
  allowUpgrades: true,
  perMessageDeflate: {
    threshold: 1024, // Only compress messages larger than 1KB
    zlibDeflateOptions: {
      chunkSize: 16 * 1024 // 16KB chunks
    },
    zlibInflateOptions: {
      windowBits: 15
    },
    clientNoContextTakeover: true,
    serverNoContextTakeover: true
  },
  httpCompression: true,
  maxHttpBufferSize: 1e6, // 1MB max message size
  // Connection state recovery for better reconnection
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000, // 2 minutes
    skipMiddlewares: true
  }
});

// Make io accessible to routes for delete functionality
app.set('io', io);

// Socket.io Authentication Middleware
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth.token;

    if (!token) {
      console.log('❌ No token provided');
      return next(new Error('Authentication error: No token provided'));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      console.log('❌ User not found');
      return next(new Error('Authentication error: User not found'));
    }

    // خزن بيانات اليوزر في الـ socket
    socket.userId = user._id.toString();
    socket.username = user.username;

    console.log('✅ Socket authenticated for user:', user.username);
    next();
  } catch (error) {
    console.error('❌ Socket authentication error:', error.message);
    next(new Error('Authentication error'));
  }
});

// Socket.io connection handling
io.on('connection', async (socket) => {
  console.log('✅ User connected:', socket.username, '(Socket:', socket.id + ')');

  try {
    // حدث حالة اليوزر لـ online
    await User.findByIdAndUpdate(socket.userId, {
      isOnline: true,
      lastSeen: new Date()
    });

    // انضم لغرفة اليوزر علشان نرسل له تحديثات
    socket.join(`user_${socket.userId}`);

    // أعلن لكل اليوزرز إن اليوزر ده اتصّل
    socket.broadcast.emit('user_status_changed', {
      userId: socket.userId,
      username: socket.username,
      isOnline: true,
      lastSeen: new Date()
    });

    // Join conversation room
    socket.on('join_conversation', (conversationId) => {
      socket.join(conversationId);
      console.log(`User ${socket.username} joined conversation ${conversationId}`);
    });

    // Handle sending messages
socket.on('edit_message', async (data) => {
  try {
    const { messageId, conversationId, content, version, requestId } = data;

    if (!content || !content.trim()) {
      socket.emit('edit_message_error', { 
        error: 'Message content is required',
        messageId,
        requestId 
      });
      return;
    }

    const message = await Message.findById(messageId);
    if (!message) {
      socket.emit('edit_message_error', { 
        error: 'Message not found',
        messageId,
        requestId 
      });
      return;
    }

    // Check if message is deleted
    if (message.isDeleted) {
      socket.emit('edit_message_error', { 
        error: 'Cannot edit deleted message',
        messageId,
        requestId 
      });
      return;
    }

    const isSender = message.sender.toString() === socket.userId;
    if (!isSender) {
      socket.emit('edit_message_error', { 
        error: 'You can only edit your own messages',
        messageId,
        requestId 
      });
      return;
    }

    const isFileOnly = message.attachment && (!message.content || !message.content.trim());
    if (isFileOnly) {
      socket.emit('edit_message_error', { 
        error: 'Cannot edit file-only messages',
        messageId,
        requestId 
      });
      return;
    }

    // Conflict detection
    if (version !== undefined && message.version !== version) {
      socket.emit('edit_message_conflict', {
        messageId,
        requestId,
        currentVersion: message.version,
        currentContent: message.content,
        error: 'Message was edited by another user'
      });
      return;
    }

    // Store original content if first edit
    if (!message.originalContent && message.content) {
      message.originalContent = message.content;
    }

    const sanitized = sanitizeText(content.trim());
    message.content = sanitized;
    await message.save();

    await message.populate('sender', 'username profilePic avatarDecoration');

    // Emit confirmation to sender first
    socket.emit('edit_message_confirm', {
      messageId,
      requestId,
      message: {
        ...message.toObject(),
        version: message.version
      }
    });

    // Broadcast to all other users in conversation
    socket.to(conversationId).emit('message_edited', {
      ...message.toObject(),
      version: message.version
    });
  } catch (error) {
    console.error('❌ Socket edit message error:', error);
    socket.emit('edit_message_error', { 
      error: 'Failed to edit message',
      messageId: data.messageId,
      requestId: data.requestId
    });
  }
});

socket.on('send_message', async (data) => {
  try {
    const { conversationId, content, attachment, replyTo } = data;

    if (process.env.NODE_ENV === 'development') {
      console.log('📤 Socket message from:', socket.username, 'Content:', content, 'Attachment:', attachment, 'ReplyTo:', replyTo);
    }

    // Create message data
    const messageData = {
      conversation: conversationId,
      sender: socket.userId,
    };

    // Only add content if it's a text message (not a file message)
    if (content && content.trim() && !attachment) {
      messageData.content = content;
    }

    // Add attachment if present
    if (attachment) {
      messageData.attachment = attachment;
    }

    // Add replyTo if present
    if (replyTo) {
      messageData.replyTo = replyTo;
    }

    const message = await Message.create(messageData);
    await message.populate('sender', 'username profilePic avatarDecoration');
    if (message.replyTo) {
      await message.populate('replyTo', 'content sender attachment');
      if (message.replyTo.sender) {
        await message.populate('replyTo.sender', 'username profilePic avatarDecoration');
      }
    }

    // Update conversation in parallel with message creation
    const [updatedConversation] = await Promise.all([
      Conversation.findByIdAndUpdate(
        conversationId,
        {
          lastMessage: message._id,
          updatedAt: new Date()
        },
        { new: true }
      ).populate('participants', 'username profilePic isOnline')
       .populate('lastMessage'),
      // Pre-populate message for faster response
      Promise.resolve()
    ]);

    // Convert to plain object to ensure all populated fields are included
    const messageObj = message.toObject ? message.toObject() : (message.toJSON ? message.toJSON() : message);
    
    // Broadcast to all in conversation - optimized single emit
    io.to(conversationId).emit('new_message', messageObj);

    // Batch conversation updates for better performance
    const participantIds = updatedConversation.participants
      .filter(p => p._id.toString() !== socket.userId)
      .map(p => p._id.toString());

    // Only send updates for 1-on-1 conversations (groups handle updates differently)
    if (!updatedConversation.isGroup && participantIds.length > 0) {
      const otherParticipant = updatedConversation.participants.find(
        p => p._id.toString() !== socket.userId
      );

      if (otherParticipant) {
        const conversationUpdate = {
          _id: updatedConversation._id,
          otherUser: otherParticipant,
          lastMessage: message,
          updatedAt: updatedConversation.updatedAt
        };

        io.to(`user_${otherParticipant._id}`).emit('conversation_updated', conversationUpdate);
      }
    }

  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.error('❌ Socket message error:', error);
    }
    socket.emit('message_error', { error: 'Failed to send message' });
  }
});

// Handle delete message
socket.on('delete_message', async (data) => {
  try {
    const { messageId, conversationId, requestId } = data;
    
    console.log('🗑️ Socket delete message request:', { messageId, conversationId, user: socket.username });

    // Verify user can delete this message
    const message = await Message.findById(messageId)
      .populate('conversation')
      .populate('sender');
      
    if (!message) {
      socket.emit('delete_message_error', { 
        error: 'Message not found',
        messageId,
        requestId 
      });
      return;
    }

    // Check if already deleted
    if (message.isDeleted) {
      // Still send confirmation if user owns it
      const isSender = message.sender._id.toString() === socket.userId;
      if (isSender) {
        socket.emit('delete_message_confirm', {
          messageId,
          requestId,
          alreadyDeleted: true
        });
      } else {
        socket.emit('delete_message_error', { 
          error: 'Message not found',
          messageId,
          requestId 
        });
      }
      return;
    }

    const isSender = message.sender._id.toString() === socket.userId;
    // TODO: Add admin check if needed

    if (!isSender) {
      socket.emit('delete_message_error', { 
        error: 'You can only delete your own messages',
        messageId,
        requestId 
      });
      return;
    }

    // Soft delete the message
    message.isDeleted = true;
    message.deletedAt = new Date();
    message.deletedBy = socket.userId;
    await message.save();

    // Find new last message
    const newLastMessage = await Message.findOne({ 
      conversation: conversationId,
      isDeleted: { $ne: true }
    }).sort({ createdAt: -1 });

    // Update conversation
    await Conversation.findByIdAndUpdate(conversationId, {
      lastMessage: newLastMessage ? newLastMessage._id : null,
      updatedAt: new Date()
    });

    // Emit confirmation to sender first
    socket.emit('delete_message_confirm', {
      messageId,
      requestId,
      newLastMessage: newLastMessage
    });

    // Broadcast to all other users in the conversation
    socket.to(conversationId).emit('message_deleted', {
      messageId: messageId,
      conversationId: conversationId,
      deletedBy: socket.userId,
      deletedAt: message.deletedAt,
      newLastMessage: newLastMessage
    });

    console.log('✅ Message deleted via socket:', messageId);

  } catch (error) {
    console.error('❌ Socket delete message error:', error);
    socket.emit('delete_message_error', { 
      error: 'Failed to delete message',
      messageId: data.messageId,
      requestId: data.requestId
    });
  }
});

    // Message delivered ack from recipient
    socket.on('message_delivered', async ({ conversationId, messageId }) => {
      try {
        const msg = await Message.findById(messageId);
        if (!msg) return;
        if (msg.sender.toString() === socket.userId.toString()) return; // ignore self
        msg.setDeliveredFor(socket.userId);
        await msg.save();
        const deliveredAt = msg.delivery.find(d => d.user.toString() === socket.userId.toString())?.deliveredAt;
        io.to(conversationId).emit('message_status_update', {
          conversationId,
          messageId,
          userId: socket.userId,
          deliveredAt
        });
      } catch (e) {}
    });

    // Message seen ack from recipient (batch)
    socket.on('message_seen', async ({ conversationId, messageIds }) => {
      try {
        if (!Array.isArray(messageIds) || messageIds.length === 0) return;
        const msgs = await Message.find({ _id: { $in: messageIds } });
        for (const msg of msgs) {
          if (msg.sender.toString() === socket.userId.toString()) continue; // ignore self
          msg.setSeenFor(socket.userId);
          await msg.save();
          const seenAt = msg.delivery.find(d => d.user.toString() === socket.userId.toString())?.seenAt;
          io.to(conversationId).emit('message_status_update', {
            conversationId,
            messageId: msg._id,
            userId: socket.userId,
            seenAt
          });
        }
      } catch (_) {}
    });

    // Handle typing indicators
    socket.on('typing_start', (conversationId) => {
      socket.to(conversationId).emit('user_typing', {
        userId: socket.userId,
        username: socket.username,
        isTyping: true
      });
    });

    socket.on('typing_stop', (conversationId) => {
      socket.to(conversationId).emit('user_typing', {
        userId: socket.userId,
        username: socket.username,
        isTyping: false
      });
    });

    // Handle disconnect
    socket.on('disconnect', async () => {
      console.log('❌ User disconnected:', socket.username, '(Socket:', socket.id + ')');

      try {
        // حدث حالة اليوزر لـ offline
        await User.findByIdAndUpdate(socket.userId, {
          isOnline: false,
          lastSeen: new Date()
        });

        // أرسل تحديث لكل اليوزرز إن اليوزر ده offline
        socket.broadcast.emit('user_status_changed', {
          userId: socket.userId,
          username: socket.username,
          isOnline: false,
          lastSeen: new Date()
        });
      } catch (error) {
        console.error('❌ Error updating user status on disconnect:', error);
      }
    });

  } catch (error) {
    console.error('❌ Error in socket connection:', error);
  }
});

// Route أساسي للتحقق من السيرفر
app.get('/api/health', async (req, res) => {
  const mongoState = mongoose.connection.readyState;
  const mongoStates = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  };
  
  // Check if MongoDB is responsive
  let mongoOk = false;
  try {
    if (mongoState === 1) {
      await mongoose.connection.db.admin().ping();
      mongoOk = true;
    }
  } catch {
    mongoOk = false;
  }
  
  const status = mongoOk ? 200 : 503;
  
  res.status(status).json({
    message: mongoOk ? 'Server is running!' : 'Server is degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    mongodb: {
      status: mongoStates[mongoState] || 'unknown',
      connected: mongoOk
    },
    sockets: {
      connected: io.engine?.clientsCount || 0
    }
  });
});

// 404 handler
app.use(notFoundHandler);

// Global error handler (must be last)
app.use(errorHandler);

// الاتصال بقاعدة البيانات وتشغيل السيرفر
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const MONGO_URI = process.env.MONGO_URI;

// MongoDB connection options for stability
const mongooseOptions = {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
  family: 4, // Use IPv4
  heartbeatFrequencyMS: 10000, // Check connection every 10 seconds
};

// Handle MongoDB connection events
mongoose.connection.on('connected', () => {
  console.log('✅ MongoDB connected');
});

mongoose.connection.on('error', (err) => {
  console.error('❌ MongoDB connection error:', err);
});

mongoose.connection.on('disconnected', () => {
  console.log('⚠️ MongoDB disconnected. Attempting to reconnect...');
});

mongoose.connection.on('reconnected', () => {
  console.log('✅ MongoDB reconnected');
});

// Handle process-level errors to prevent silent crashes
process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', error);
  // Give time to log before exit
  setTimeout(() => process.exit(1), 1000);
});

// Graceful shutdown
const gracefulShutdown = async (signal) => {
  console.log(`\n${signal} received. Shutting down gracefully...`);
  
  // Close socket.io connections
  io.close(() => {
    console.log('✅ Socket.io connections closed');
  });
  
  // Close HTTP server
  server.close(() => {
    console.log('✅ HTTP server closed');
  });
  
  // Close MongoDB connection
  try {
    await mongoose.connection.close();
    console.log('✅ MongoDB connection closed');
    process.exit(0);
  } catch (err) {
    console.error('❌ Error during shutdown:', err);
    process.exit(1);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Keep-alive interval to prevent idle disconnections
let keepAliveInterval;

mongoose.connect(MONGO_URI, mongooseOptions)
  .then(() => {
    console.log('✅ Connected to MongoDB');
    
    // Start keep-alive ping to MongoDB every 30 seconds
    keepAliveInterval = setInterval(async () => {
      try {
        if (mongoose.connection.readyState === 1) {
          await mongoose.connection.db.admin().ping();
        }
      } catch (err) {
        console.error('❌ MongoDB keep-alive ping failed:', err.message);
      }
    }, 30000);
    
    server.listen(PORT, HOST, () => {
      console.log(`🚀 Server running on http://${HOST}:${PORT}`);
      console.log(`🔌 Socket.io ready with authentication`);
      console.log(`📁 Static files served from: ${path.join(process.cwd(), 'uploads')}`);
      console.log(`📊 Health check: http://localhost:${PORT}/api/health`);
    });
  })
  .catch(err => {
    console.error('❌ MongoDB connection error:', err);
    process.exit(1);
  });