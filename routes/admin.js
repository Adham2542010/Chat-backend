import express from 'express';
import { 
  getDashboardStats, 
  getAllUsersForAdmin, 
  deleteUser, 
  toggleUserStatus,
  updateUserRole 
} from '../controllers/adminController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

// كل الـ routes محتاجة authentication و admin privileges
router.use(protect);

router.get('/dashboard', getDashboardStats);
router.get('/users', getAllUsersForAdmin);
router.delete('/users/:userId', deleteUser);
router.patch('/users/:userId/status', toggleUserStatus);
router.patch('/users/:userId/role', updateUserRole);

export default router;