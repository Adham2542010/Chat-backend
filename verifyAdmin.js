import mongoose from 'mongoose';
import User from './models/User.js';
import dotenv from 'dotenv';

dotenv.config();

const verifyAdmin = async () => {
  try {
    const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/chat-app';
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connected to MongoDB');

    // Check the admin user
    const adminUser = await User.findOne({ email: 'admin@chat.com' }).select('+password');
    
    if (!adminUser) {
      console.log('❌ Admin user not found!');
      console.log('Creating admin user...');
      
      // Create the admin user
      const newAdmin = await User.create({
        username: 'admin',
        email: 'admin@chat.com',
        password: 'admin123',
        role: 'admin'
      });
      console.log('✅ Admin user created successfully!');
    } else {
      console.log('✅ Admin user found:');
      console.log(`Username: ${adminUser.username}`);
      console.log(`Email: ${adminUser.email}`);
      console.log(`Role: ${adminUser.role}`);
      
      // Verify the password
      const isPasswordCorrect = await adminUser.correctPassword('admin123', adminUser.password);
      console.log(`Password check: ${isPasswordCorrect ? '✅ Correct' : '❌ Incorrect'}`);
      
      if (!isPasswordCorrect) {
        console.log('🔄 Updating admin password...');
        adminUser.password = 'admin123';
        await adminUser.save();
        console.log('✅ Admin password updated!');
      }
    }

    console.log('\n🎯 Admin Credentials:');
    console.log('Email: admin@chat.com');
    console.log('Password: admin123');
    console.log('Role: admin');

    await mongoose.connection.close();
    
  } catch (error) {
    console.error('❌ Error verifying admin:', error);
    process.exit(1);
  }
};

verifyAdmin();