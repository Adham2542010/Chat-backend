import express from 'express';
import {
  sendFriendRequest,
  acceptFriendRequest,
  rejectFriendRequest,
  cancelFriendRequest,
  getPendingRequests,
  getSentRequests,
  getFriends,
  removeFriend,
  getFriendshipStatus,
  getRejectionCount
} from '../controllers/friendController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

// Friend requests
router.post('/request', protect, sendFriendRequest);
router.post('/request/:requestId/accept', protect, acceptFriendRequest);
router.post('/request/:requestId/reject', protect, rejectFriendRequest);
router.delete('/request/:requestId', protect, cancelFriendRequest);

// Get requests
router.get('/requests/pending', protect, getPendingRequests);
router.get('/requests/sent', protect, getSentRequests);

// Friends list
router.get('/', protect, getFriends);
router.delete('/:friendId', protect, removeFriend);

// Friendship status
router.get('/status/:targetUserId', protect, getFriendshipStatus);
router.get('/rejection-count/:targetUserId', protect, getRejectionCount);

export default router;
