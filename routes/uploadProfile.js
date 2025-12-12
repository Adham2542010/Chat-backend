import express from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { protect } from '../middleware/auth.js';
import User from '../models/User.js';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Configure multer for profile pictures
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = path.join(process.cwd(), 'uploads', 'profiles');
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    // Create unique filename with timestamp and user ID
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const fileExtension = path.extname(file.originalname);
    cb(null, 'profile-' + req.user._id + '-' + uniqueSuffix + fileExtension);
  }
});

// File filter for images only
const fileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/')) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed!'), false);
  }
};

const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  }
});

// Profile picture upload endpoint
router.post('/profile', protect, upload.single('profilePic'), async (req, res) => {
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

    const fs = await import('fs');
    const isGif = req.file.mimetype === 'image/gif';
    let fileUrl;

    if (isGif) {
      // For GIFs, resize while preserving animation
      const processedFilename = 'processed-' + path.parse(req.file.filename).name + '.gif';
      const processedImagePath = path.join(req.file.destination, processedFilename);

      await sharp(req.file.path, { animated: true })
        .resize(400, 400, { fit: 'cover' })
        .gif()
        .toFile(processedImagePath);

      fileUrl = `/uploads/profiles/${processedFilename}`;
      fs.unlinkSync(req.file.path);
    } else {
      // For other images, convert to JPEG
      const processedFilename = 'processed-' + path.parse(req.file.filename).name + '.jpg';
      const processedImagePath = path.join(req.file.destination, processedFilename);

      await sharp(req.file.path)
        .resize(400, 400, { fit: 'cover' })
        .jpeg({ quality: 80 })
        .toFile(processedImagePath);

      fileUrl = `/uploads/profiles/${processedFilename}`;
      fs.unlinkSync(req.file.path);
    }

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
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({ 
      message: 'Error uploading profile picture',
      error: error.message 
    });
  }
});

// Banner image upload endpoint
router.post('/banner', protect, upload.single('banner'), async (req, res) => {
  try {
    console.log('🖼️ Banner upload request from user:', req.user._id);
    
    if (!req.file) {
      console.log('❌ No file provided');
      return res.status(400).json({ 
        message: 'No image file provided' 
      });
    }

    console.log('✅ Banner file received:', {
      originalName: req.file.originalname,
      fileName: req.file.filename,
      size: req.file.size,
      mimetype: req.file.mimetype
    });

    const fs = await import('fs');
    
    // Process banner image - resize to max dimensions while preserving aspect ratio
    const processedFilename = 'banner-' + req.user._id + '-' + Date.now() + '.jpg';
    const processedImagePath = path.join(req.file.destination, processedFilename);

    await sharp(req.file.path)
      .resize(1500, 500, { 
        fit: 'inside',  // Fit inside without cropping
        withoutEnlargement: true  // Don't upscale small images
      })
      .jpeg({ quality: 90 })
      .toFile(processedImagePath);

    const fileUrl = `/uploads/profiles/${processedFilename}`;
    
    // Clean up original file
    fs.unlinkSync(req.file.path);

    // Update user banner image in database
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { bannerImage: fileUrl },
      { new: true, runValidators: true }
    ).select('bannerImage');

    if (!updatedUser) {
      console.log('❌ User not found');
      return res.status(404).json({ message: 'User not found' });
    }

    console.log('✅ Banner updated successfully for user:', req.user._id);

    res.status(200).json({
      status: 'success',
      message: 'Banner updated successfully',
      bannerImage: updatedUser.bannerImage
    });

  } catch (error) {
    console.error('❌ Banner upload error:', error);
    
    // Clean up uploaded file if error occurs
    if (req.file) {
      const fs = await import('fs');
      try { fs.unlinkSync(req.file.path); } catch {}
    }
    
    res.status(500).json({ 
      message: 'Error uploading banner',
      error: error.message 
    });
  }
});

// Clear profile picture endpoint
router.patch('/profile/clear', protect, async (req, res) => {
  try {
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { profilePic: '' },
      { new: true }
    ).select('-password');

    res.json({ user: updatedUser });
  } catch (error) {
    console.error('❌ Error clearing profile picture:', error);
    res.status(500).json({ message: 'Failed to clear profile picture' });
  }
});

export default router;