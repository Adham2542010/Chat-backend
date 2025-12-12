import mongoose from 'mongoose';
import User from './models/User.js';
import dotenv from 'dotenv';

dotenv.config();

const makeAdmin = async () => {
  try {
    const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/chat-app';
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connected to MongoDB');

    // Find the user we want to make admin
    const user = await User.findOne({ email: 'admin@chat.com' });
    
    if (!user) {
      console.log('❌ User with email admin@chat.com not found!');
      console.log('Creating new admin user...');
      
      // Create new admin user
      const newAdmin = await User.create({
        username: 'admin',
        email: 'admin@chat.com',
        password: 'admin123',
        role: 'admin'
      });
      console.log('✅ New admin user created!');
    } else {
      // Update role to admin
      user.role = 'admin';
      await user.save();
      console.log('✅ User updated to admin role!');
    }

    // Verify the update
    const updatedUser = await User.findOne({ email: 'admin@chat.com' });
    console.log('\n🎯 Final Admin Status:');
    console.log(`Username: ${updatedUser.username}`);
    console.log(`Email: ${updatedUser.email}`);
    console.log(`Role: ${updatedUser.role}`);
    console.log(`Password: admin123`);

    await mongoose.connection.close();
    console.log('\n✅ Admin setup completed! You can now login with admin@chat.com / admin123');
    
  } catch (error) {
    console.error('❌ Error making admin:', error);
    process.exit(1);
  }
};

makeAdmin();