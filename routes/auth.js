import express from 'express';
import { register, login, logout, resetPassword, verifyEmail } from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.post('/register', register);
router.post('/verify-email', verifyEmail);
router.post('/login', login); 
router.post('/logout', protect, logout); 
router.post('/reset-password', protect, resetPassword); 

export default router;