import express from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { protect } from '../middleware/auth.js';
import Message from '../models/Message.js';
import Conversation from '../models/Conversation.js';
import User from '../models/User.js';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// ===== MULTER CONFIGURATION FOR MESSAGE FILES =====
const messageStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    const fileType = getFileType(file.mimetype);
    const folderName = getFolderName(fileType);
    const uploadPath = path.join(process.cwd(), 'uploads', 'messages', folderName);
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const fileExtension = path.extname(file.originalname);
    cb(null, 'message-' + uniqueSuffix + fileExtension);
  }
});

// ===== MULTER CONFIGURATION FOR PROFILE PICTURES =====
const profileStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = path.join(process.cwd(), 'uploads', 'profiles');
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const fileExtension = path.extname(file.originalname);
    cb(null, 'profile-' + req.user._id + '-' + uniqueSuffix + fileExtension);
  }
});

// File filter for both message files and profile pictures
const fileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/') || 
      file.mimetype.startsWith('audio/') || 
      file.mimetype.startsWith('video/') ||
      file.mimetype === 'application/pdf' ||
      file.mimetype.includes('word') ||
      file.mimetype.includes('excel') ||
      file.mimetype.includes('powerpoint') ||
      file.mimetype.includes('text')) {
    cb(null, true);
  } else {
    cb(new Error('Unsupported file type!'), false);
  }
};

// Profile picture file filter (images only)
const profileFileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/')) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed for profile pictures!'), false);
  }
};

// Create multer instances
const uploadMessageFile = multer({
  storage: messageStorage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit for message files
  }
});

const uploadProfile = multer({
  storage: profileStorage,
  fileFilter: profileFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit for profile pictures
  }
});

// Helper functions for file type detection
const getFileType = (mimeType) => {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.startsWith('video/')) return 'video';
  return 'file';
};

const getFolderName = (fileType) => {
  const folderMap = {
    'image': 'images',
    'audio': 'audios',
    'video': 'files',
    'file': 'files'
  };
  return folderMap[fileType] || 'files';
};

// Track ongoing uploads to prevent duplicates
const ongoingUploads = new Map();

// ===== MESSAGE FILE UPLOAD ROUTE =====
router.post('/messages', protect, uploadMessageFile.single('file'), async (req, res) => {
  let uploadKey = null;
  
  try {
    const { conversationId } = req.body;
    
    console.log('📤 Upload request received:', {
      hasFile: !!req.file,
      conversationId: conversationId,
      user: req.user._id
    });

    if (!req.file) {
      console.log('❌ No file in request');
      return res.status(400).json({ 
        message: 'No file provided'
      });
    }

    if (!conversationId) {
      console.log('❌ No conversationId provided');
      return res.status(400).json({ 
        message: 'Conversation ID is required'
      });
    }

    // Create unique key for this upload to prevent duplicates
    uploadKey = `${conversationId}-${req.file.originalname}-${req.file.size}-${Date.now()}`;
    
    // Check if this upload is already in progress
    if (ongoingUploads.has(uploadKey)) {
      console.log('🔄 Upload already in progress for:', uploadKey);
      return res.status(409).json({ 
        message: 'Upload already in progress for this file'
      });
    }

    // Mark upload as in progress
    ongoingUploads.set(uploadKey, true);

    // Verify conversation exists and user is participant
    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: req.user._id
    });

    if (!conversation) {
      console.log('❌ Conversation not found or user not participant');
      ongoingUploads.delete(uploadKey);
      return res.status(404).json({ 
        message: 'Conversation not found'
      });
    }

    // Block check: prevent sending attachments if blocked
    const conv = await Conversation.findById(conversationId).populate('participants', 'blockedUsers');
    if (conv) {
      const senderId = req.user._id.toString();
      const other = conv.participants.find(p => p._id.toString() !== senderId);
      const otherBlockedSender = other?.blockedUsers?.some(id => id.toString() === senderId);
      if (otherBlockedSender) {
        ongoingUploads.delete(uploadKey);
        return res.status(403).json({ message: "You can’t message this user" });
      }
    }

    // Determine file type and folder
    const fileType = getFileType(req.file.mimetype);
    const folderName = getFolderName(fileType);
    
    // Create file URL based on your folder structure
    const fileUrl = `/uploads/messages/${folderName}/${req.file.filename}`;
    
    console.log('📄 Processing file upload:', {
      originalName: req.file.originalname,
      fileName: req.file.filename,
      fileType: fileType,
      folder: folderName,
      fileUrl: fileUrl,
      size: req.file.size,
      mimetype: req.file.mimetype,
      uploadKey: uploadKey
    });

    // Parse duration from form data (for audio/video files)
    const duration = req.body.duration ? parseFloat(req.body.duration) : undefined;

    // Parse batch info from form data (for multiple image uploads)
    const batchId = req.body.batchId || undefined;
    const batchIndex = req.body.batchIndex !== undefined ? parseInt(req.body.batchIndex) : undefined;
    const batchTotal = req.body.batchTotal !== undefined ? parseInt(req.body.batchTotal) : undefined;

    // Create message with attachment ONLY - NO CONTENT FIELD
    const attachmentData = {
      fileType: fileType,
      fileName: req.file.originalname,
      fileUrl: fileUrl,
      fileSize: req.file.size,
      mimeType: req.file.mimetype
    };
    
    // Add duration for audio/video files
    if (duration && (fileType === 'audio' || fileType === 'video')) {
      attachmentData.duration = duration;
    }
    
    // Add batch info for grouped images
    if (batchId && batchIndex !== undefined && batchTotal !== undefined) {
      attachmentData.batchId = batchId;
      attachmentData.batchIndex = batchIndex;
      attachmentData.batchTotal = batchTotal;
    }

    const message = await Message.create({
      conversation: conversationId,
      sender: req.user._id,
      attachment: attachmentData
    });

    // Populate sender info
    await message.populate('sender', 'username profilePic avatarDecoration');

    // Update conversation and get participants for socket broadcast
    const updatedConversation = await Conversation.findByIdAndUpdate(
      conversationId,
      {
        lastMessage: message._id,
        updatedAt: new Date()
      },
      { new: true }
    ).populate('participants', 'username profilePic isOnline');

    console.log('✅ Message created successfully:', message._id);

    // Clean up ongoing uploads tracking
    ongoingUploads.delete(uploadKey);

    // Emit the new message via socket for real-time delivery
    const io = req.app.get('io');
    if (io) {
      const messageObj = message.toObject();
      
      // Broadcast to all users in the conversation (including sender for confirmation)
      io.to(conversationId).emit('new_message', messageObj);
      
      // Send conversation update to other participants
      if (updatedConversation && !updatedConversation.isGroup) {
        const otherParticipant = updatedConversation.participants.find(
          p => p._id.toString() !== req.user._id.toString()
        );
        
        if (otherParticipant) {
          const conversationUpdate = {
            _id: updatedConversation._id,
            otherUser: otherParticipant,
            lastMessage: messageObj,
            updatedAt: updatedConversation.updatedAt
          };
          
          io.to(`user_${otherParticipant._id}`).emit('conversation_updated', conversationUpdate);
        }
      }
      
      console.log('📡 Message broadcasted via socket to conversation:', conversationId);
    }

    res.status(201).json(message);

  } catch (error) {
    console.error('❌ File upload error:', error);
    
    // Clean up ongoing uploads tracking on error
    if (uploadKey) {
      ongoingUploads.delete(uploadKey);
    }
    
    res.status(500).json({ 
      error: error.message,
      details: 'Internal server error during file upload'
    });
  }
});

// ===== PROFILE PICTURE UPLOAD ROUTE =====
router.post('/profile', protect, uploadProfile.single('profilePic'), async (req, res) => {
  try {
    console.log('📸 Profile picture upload request from user:', req.user._id);
    
    if (!req.file) {
      console.log('❌ No file provided');
      return res.status(400).json({ 
        message: 'No image file provided' 
      });
    }

    console.log('✅ File received:', {
      originalName: req.file.originalname,
      fileName: req.file.filename,
      size: req.file.size,
      mimetype: req.file.mimetype
    });

    // Process image with sharp (resize and optimize)
    const processedImagePath = path.join(req.file.destination, 'processed-' + req.file.filename);
    
    await sharp(req.file.path)
      .resize(400, 400) // Resize to square
      .jpeg({ quality: 80 }) // Convert to JPEG for better compression
      .toFile(processedImagePath);

    // Create file URL
    const fileUrl = `/uploads/profiles/processed-${req.file.filename}`;

    // Update user profile picture in database
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { 
        profilePic: fileUrl 
      },
      { 
        new: true, 
        runValidators: true 
      }
    ).select('-password'); // Don't return password

    if (!updatedUser) {
      console.log('❌ User not found');
      return res.status(404).json({ 
        message: 'User not found' 
      });
    }

    console.log('✅ Profile picture updated successfully for user:', updatedUser.username);

    res.status(200).json({
      status: 'success',
      message: 'Profile picture updated successfully',
      user: updatedUser
    });

  } catch (error) {
    console.error('❌ Profile picture upload error:', error);
    
    // Clean up uploaded file if error occurs
    if (req.file) {
      const fs = await import('fs');
      try {
        fs.unlinkSync(req.file.path);
        // Also try to delete processed file if it exists
        const processedPath = path.join(req.file.destination, 'processed-' + req.file.filename);
        if (fs.existsSync(processedPath)) {
          fs.unlinkSync(processedPath);
        }
      } catch (cleanupError) {
        console.error('Error cleaning up files:', cleanupError);
      }
    }
    
    res.status(500).json({ 
      message: 'Error uploading profile picture',
      error: error.message 
    });
  }
});

// ===== CLEAR PROFILE PICTURE ROUTE =====
router.patch('/profile/clear', protect, async (req, res) => {
  try {
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { profilePic: '' },
      { new: true, runValidators: true }
    ).select('-password');

    if (!updatedUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({
      status: 'success',
      message: 'Profile picture removed successfully',
      user: updatedUser,
    });
  } catch (error) {
    console.error('❌ Error clearing profile picture:', error);
    return res.status(500).json({ message: 'Error clearing profile picture', error: error.message });
  }
});

export default router;