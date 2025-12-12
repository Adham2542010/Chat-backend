import express from 'express';
import { getOrCreateConversation, getUserConversations, archiveConversation, unarchiveConversation, deleteConversation, getArchivedDirectMessages } from '../controllers/conversationController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.get('/my-conversations', protect, getUserConversations);
router.get('/archived/direct-messages', protect, getArchivedDirectMessages);
router.post('/get-or-create', protect, getOrCreateConversation);
router.patch('/:id/archive', protect, archiveConversation);
router.patch('/:id/unarchive', protect, unarchiveConversation);
router.delete('/:id', protect, deleteConversation);

export default router;