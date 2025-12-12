import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: [true, 'Username is required'],
    unique: true,
    trim: true,
    minlength: [3, 'Username must be at least 3 characters'],
    maxlength: [30, 'Username cannot exceed 30 characters']
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please enter a valid email']
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    minlength: [6, 'Password must be at least 6 characters']
  },
  profilePic: {
    type: String,
    default: ''
  },
  lastSeen: {
    type: Date,
    default: Date.now
  },
  isOnline: {
    type: Boolean,
    default: false
  },
  role: {
    type: String,
    enum: ['user', 'admin'],
    default: 'user'
  },
  isActive: {
    type: Boolean,
    default: true
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  emailVerificationCode: String,
  emailVerificationExpires: Date,
  blockedUsers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  friends: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  note: {
    text: {
      type: String,
      trim: true,
      maxlength: 60
    },
    createdAt: Date,
    expiresAt: Date
  },
  bio: {
    type: String,
    trim: true,
    maxlength: 200,
    default: ''
  },
  displayName: {
    type: String,
    trim: true,
    maxlength: 50,
    default: ''
  },
  location: {
    type: String,
    trim: true,
    maxlength: 100,
    default: ''
  },
  bannerColor: {
    type: String,
    default: '#3b82f6'
  },
  bannerColorEnd: {
    type: String,
    default: '#06b6d4'
  },
  bannerImage: {
    type: String,
    default: ''
  },
  bannerOpacity: {
    type: Number,
    default: 100,
    min: 30,
    max: 100
  },
  cardColor: {
    type: String,
    default: '#3b82f6'
  },
  cardColorEnd: {
    type: String,
    default: '#06b6d4'
  },
  cardOpacity: {
    type: Number,
    default: 80,
    min: 20,
    max: 100
  },
  avatarDecoration: {
    type: String,
    default: null
  },
  // Profile song from Deezer
  profileSong: {
    id: { type: Number },
    title: { type: String },
    artist: { type: String },
    cover: { type: String },
    preview: { type: String }
  },
  // Unlocked decorations per tier level (tier 1 = index 0, tier 2 = index 1, etc.)
  unlockedDecorations: {
    type: [[String]], // Array of arrays: [[tier1 decorations], [tier2 decorations], ...]
    default: []
  }
}, {
  timestamps: true
});

// Indexes for better query performance
// Note: email and username already have unique indexes from "unique: true"
userSchema.index({ isOnline: 1, lastSeen: -1 }); // For online users queries
userSchema.index({ role: 1 }); // For admin queries
userSchema.index({ isActive: 1 }); // For active user filtering
userSchema.index({ blockedUsers: 1 }); // For blocking queries
userSchema.index({ friends: 1 }); // For friends queries
userSchema.index({ 'note.expiresAt': 1 }); // For notes expiry queries

// Hash password قبل الحفظ
userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  // If password already looks like a bcrypt hash, skip rehashing
  if (typeof this.password === 'string' && /^\$2[aby]\$/.test(this.password)) {
    return next();
  }
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// مقارنة كلمات المرور
userSchema.methods.correctPassword = async function(candidatePassword, userPassword) {
  return await bcrypt.compare(candidatePassword, userPassword);
};

export default mongoose.model('User', userSchema);