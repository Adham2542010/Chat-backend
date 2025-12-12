import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema({
  conversation: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Conversation',
    required: true
  },
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  content: {
    type: String,
    // Remove required validation - allow empty content for file messages
    default: ''
  },
  type: {
    type: String,
    enum: ['text', 'system'],
    default: 'text'
  },
  attachment: {
    fileType: {
      type: String,
      enum: ['image', 'file', 'audio', 'video'],
    },
    fileName: String,
    fileUrl: String,
    fileSize: Number,
    mimeType: String,
    duration: Number, // Duration in seconds for audio/video files
    // Batch grouping for multiple images uploaded together
    batchId: String,
    batchIndex: Number,
    batchTotal: Number
  },
  // Deprecated: readBy (kept for backward compatibility)
  readBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  // Delivery/Seen per-user for robust status tracking
  delivery: [
    {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      deliveredAt: { type: Date },
      seenAt: { type: Date }
    }
  ],
  edited: { type: Boolean, default: false },
  editedAt: { type: Date },
  replyTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message'
  },
  // Soft delete fields
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date },
  deletedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  // Edit history and version control
  originalContent: { type: String },
  editHistory: [{
    content: { type: String, required: true },
    editedAt: { type: Date, default: Date.now },
    editedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    }
  }],
  version: { type: Number, default: 1 }
}, {
  timestamps: true
});

// Helper to set delivery data idempotently
messageSchema.methods.setDeliveredFor = function(userId) {
  const uid = userId.toString();
  let entry = this.delivery.find(e => e.user.toString() === uid);
  if (!entry) {
    this.delivery.push({ user: userId, deliveredAt: new Date() });
  } else if (!entry.deliveredAt) {
    entry.deliveredAt = new Date();
  }
};

messageSchema.methods.setSeenFor = function(userId) {
  const uid = userId.toString();
  let entry = this.delivery.find(e => e.user.toString() === uid);
  if (!entry) {
    this.delivery.push({ user: userId, deliveredAt: new Date(), seenAt: new Date() });
  } else {
    if (!entry.deliveredAt) entry.deliveredAt = new Date();
    if (!entry.seenAt) entry.seenAt = new Date();
  }
};

// Pre-save hook to track original content and edit history
messageSchema.pre('save', function(next) {
  // If this is a new message and has content, store original
  if (this.isNew && this.content) {
    this.originalContent = this.content;
  }
  
  // If content is being modified and it's an edit (not initial creation)
  if (this.isModified('content') && !this.isNew && this.content !== this.originalContent) {
    // Increment version
    this.version = (this.version || 1) + 1;
    
    // Add to edit history if not already there
    if (!this.editHistory || this.editHistory.length === 0 || 
        this.editHistory[this.editHistory.length - 1].content !== this.content) {
      this.editHistory = this.editHistory || [];
      this.editHistory.push({
        content: this.content,
        editedAt: new Date(),
        editedBy: this.sender
      });
    }
    
    this.edited = true;
    this.editedAt = new Date();
  }
  
  next();
});

// Query helper to exclude deleted messages by default
messageSchema.query.notDeleted = function() {
  return this.where({ isDeleted: { $ne: true } });
};

// Indexes for better performance
messageSchema.index({ conversation: 1, createdAt: -1 }); // Primary query pattern
messageSchema.index({ conversation: 1, 'delivery.user': 1 }); // Delivery tracking
messageSchema.index({ sender: 1, createdAt: -1 }); // User message queries
messageSchema.index({ type: 1 }); // System message filtering
messageSchema.index({ createdAt: -1 }); // Time-based queries
messageSchema.index({ isDeleted: 1 }); // Soft delete filtering
messageSchema.index({ conversation: 1, isDeleted: 1, createdAt: -1 }); // Optimized query for non-deleted messages
// Compound index for last message lookup (used in conversation lists)
messageSchema.index({ conversation: 1, isDeleted: 1, _id: -1 }); // Fast last message lookup

export default mongoose.model('Message', messageSchema);