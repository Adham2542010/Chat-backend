import express from 'express';
import { protect } from '../middleware/auth.js';
import {
  createGroup,
  getMyGroups,
  getGroupById,
  updateGroup,
  addMembers,
  removeMember,
  leaveGroup,
  transferAdmin,
  addGroupAdmin,
  removeGroupAdmin,
  deleteGroup,
  getArchivedGroupChats
} from '../controllers/groupController.js';

const router = express.Router();

// Create a new group
router.post('/', protect, createGroup);

// List my groups
router.get('/', protect, getMyGroups);

// Get archived group chats only
router.get('/archived', protect, getArchivedGroupChats);

// Get a group by id
router.get('/:id', protect, getGroupById);

// Update group name/photo (admin only)
router.patch('/:id', protect, updateGroup);

// Add members (admin only)
router.post('/:id/members', protect, addMembers);

// Remove a specific member (admin only)
router.delete('/:id/members/:userId', protect, removeMember);

// Leave group (self)
router.post('/:id/leave', protect, leaveGroup);

// Transfer ownership (owner only)
router.post('/:id/transfer-admin', protect, transferAdmin);

// Add a co-admin (admin only)
router.post('/:id/admins', protect, addGroupAdmin);

// Remove a co-admin (owner or self)
router.delete('/:id/admins/:userId', protect, removeGroupAdmin);

// Delete group (admin only)
router.delete('/:id', protect, deleteGroup);

export default router;
