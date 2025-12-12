import express from 'express';
import { 
  getMessages, 
  sendMessage, 
  uploadFileMessage, 
  deleteMessage,
  editMessage,
  markDelivered,
  markSeen
} from '../controllers/messageController.js';
import { uploadMessageFile } from '../middleware/uploadMessageFiles.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.get('/:conversationId', protect, getMessages);
router.post('/', protect, sendMessage);
router.post('/upload', protect, uploadMessageFile, uploadFileMessage);
router.patch('/:messageId', protect, editMessage);
router.delete('/:messageId', protect, deleteMessage);
router.post('/:messageId/delivered', protect, markDelivered);
router.post('/:messageId/seen', protect, markSeen);

export default router;