import mongoose from 'mongoose';
import User from './models/User.js';
import dotenv from 'dotenv';

dotenv.config();

const checkAdmin = async () => {
  try {
    const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/chat-app';
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connected to MongoDB');

    // Get all users
    const allUsers = await User.find().select('username email role');
    console.log('👥 All Users:');
    allUsers.forEach(user => {
      console.log(`- ${user.username} (${user.email}) - Role: ${user.role}`);
    });

    // Check the admin user specifically
    const adminUser = await User.findOne({ email: 'admin@chat.com' });
    console.log('\n🔍 Admin User Details:');
    if (adminUser) {
      console.log('✅ Admin user found:');
      console.log(`Username: ${adminUser.username}`);
      console.log(`Email: ${adminUser.email}`);
      console.log(`Role: ${adminUser.role}`);
      console.log(`ID: ${adminUser._id}`);
    } else {
      console.log('❌ Admin user not found!');
    }

    await mongoose.connection.close();
    
  } catch (error) {
    console.error('❌ Error checking admin:', error);
    process.exit(1);
  }
};

checkAdmin();