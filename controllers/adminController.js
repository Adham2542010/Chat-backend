import User from '../models/User.js';
import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';

export const getDashboardStats = async (req, res) => {
  try {
    // تحقق إذا اليوزر admin
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only.' });
    }

    const totalUsers = await User.countDocuments();
    const onlineUsers = await User.countDocuments({ isOnline: true });
    const totalConversations = await Conversation.countDocuments();
    const totalMessages = await Message.countDocuments();

    const recentUsers = await User.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .select('username email isOnline createdAt');

    res.json({
      stats: {
        totalUsers,
        onlineUsers,
        totalConversations,
        totalMessages
      },
      recentUsers
    });

  } catch (error) {
    console.error('❌ Error fetching dashboard stats:', error);
    res.status(500).json({ message: 'Error fetching dashboard stats' });
  }
};

export const getAllUsersForAdmin = async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only.' });
    }

    const users = await User.find()
      .select('username email profilePic isOnline lastSeen role isActive createdAt')
      .sort({ createdAt: -1 });

    res.json(users);

  } catch (error) {
    console.error('❌ Error fetching users for admin:', error);
    res.status(500).json({ message: 'Error fetching users' });
  }
};

export const deleteUser = async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only.' });
    }

    const { userId } = req.params;

    // متسمحش للـ admin يحذف نفسه
    if (userId === req.user.id) {
      return res.status(400).json({ message: 'Cannot delete your own account' });
    }

    // احذف اليوزر
    const user = await User.findByIdAndDelete(userId);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // احذف المحادثات والرسائل التابعة لليوزر
    await Conversation.deleteMany({ participants: userId });
    await Message.deleteMany({ sender: userId });

    console.log(`✅ Admin ${req.user.username} deleted user: ${user.username}`);

    res.json({ message: 'User deleted successfully' });

  } catch (error) {
    console.error('❌ Error deleting user:', error);
    res.status(500).json({ message: 'Error deleting user' });
  }
};

export const toggleUserStatus = async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only.' });
    }

    const { userId } = req.params;
    const { isActive } = req.body;

    if (userId === req.user.id) {
      return res.status(400).json({ message: 'Cannot change your own status' });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { isActive },
      { new: true }
    ).select('username email isActive');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const action = isActive ? 'activated' : 'deactivated';
    console.log(`✅ Admin ${req.user.username} ${action} user: ${user.username}`);

    res.json({ 
      message: `User ${action} successfully`,
      user 
    });

  } catch (error) {
    console.error('❌ Error toggling user status:', error);
    res.status(500).json({ message: 'Error updating user status' });
  }
};

export const updateUserRole = async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only.' });
    }

    const { userId } = req.params;
    const { role } = req.body;

    if (userId === req.user.id) {
      return res.status(400).json({ message: 'Cannot change your own role' });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { role },
      { new: true }
    ).select('username email role');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    console.log(`✅ Admin ${req.user.username} updated role for ${user.username} to ${role}`);

    res.json({ 
      message: 'User role updated successfully',
      user 
    });

  } catch (error) {
    console.error('❌ Error updating user role:', error);
    res.status(500).json({ message: 'Error updating user role' });
  }
};