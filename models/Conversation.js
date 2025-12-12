import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema({
  participants: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }],
  lastMessage: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message'
  },
  isGroup: {
    type: Boolean,
    default: false
  },
  groupName: String,
  groupPhoto: String,
  groupAdmin: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  groupAdmins: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  archived: {
    type: Boolean,
    default: false
  },
  archivedAt: Date,
  archivedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

// Indexes for better performance
conversationSchema.index({ participants: 1 }); // Primary query pattern
conversationSchema.index({ isGroup: 1, updatedAt: -1 }); // Group conversations
conversationSchema.index({ groupAdmin: 1 }); // Admin queries
conversationSchema.index({ updatedAt: -1 }); // Recent conversations
conversationSchema.index({ archived: 1, updatedAt: -1 }); // Archived conversations
// Compound indexes for optimized conversation list queries
conversationSchema.index({ participants: 1, isGroup: 1, archived: 1, updatedAt: -1 }); // Main conversation list query
conversationSchema.index({ participants: 1, archived: 1, updatedAt: -1 }); // Archived conversations query

export default mongoose.model('Conversation', conversationSchema);