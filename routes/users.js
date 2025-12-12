import express from 'express';
import { getCurrentUser, getAllUsers, searchUsers, blockUser, unblockUser, getBlockedUsers, getBlockRelationship, getUserById, updateNote, updateProfile, updateAvatarDecoration, updateProfileSong, getUnlockedDecorations, unlockDecorationsForTier, lockDecorationsForTier } from '../controllers/userController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.get('/me', protect, getCurrentUser);
router.get('/', protect, getAllUsers);
router.get('/search', protect, searchUsers);
router.post('/block', protect, blockUser);
router.post('/unblock', protect, unblockUser);
router.get('/blocked', protect, getBlockedUsers);
router.get('/blocked/relationship/:targetUserId', protect, getBlockRelationship);
router.patch('/note', protect, updateNote);
router.patch('/profile', protect, updateProfile);
router.patch('/decoration', protect, updateAvatarDecoration);
router.patch('/profile-song', protect, updateProfileSong);
router.get('/decorations/unlocked', protect, getUnlockedDecorations);
router.post('/decorations/unlock', protect, unlockDecorationsForTier);
router.post('/decorations/lock', protect, lockDecorationsForTier);
router.get('/:userId', protect, getUserById);

export default router;