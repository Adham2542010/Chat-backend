import mongoose from 'mongoose';
import User from './models/User.js';
import dotenv from 'dotenv';

dotenv.config();

const createRealUsers = async () => {
  try {
    const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/chat-app';
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connected to MongoDB');

    // Real user data for testing
    const realUsers = [
      {
        username: 'Aser Mohamed',
        email: 'aser@example.com',
        password: '123456',
        profilePic: '',
        isOnline: false
      },
      {
        username: 'Malak Hazem',
        email: 'malak@example.com',
        password: '123456',
        profilePic: '',
        isOnline: false
      }
    
    ];

    // Delete old users if you want to start fresh
    // await User.deleteMany({});
    
    for (const userData of realUsers) {
      const existingUser = await User.findOne({ 
        $or: [
          { email: userData.email },
          { username: userData.username }
        ]
      });

      if (!existingUser) {
        await User.create(userData);
        console.log(`✅ Created user: ${userData.username}`);
      } else {
        console.log(`⚠️ User already exists: ${userData.username}`);
      }
    }

    console.log('\n🎯 Real users created successfully!');
    console.log('You can now login with any of these accounts:');
    realUsers.forEach(user => {
      console.log(`👤 ${user.username} / ${user.email} - Password: 123456`);
    });

    await mongoose.connection.close();
    
  } catch (error) {
    console.error('❌ Error creating real users:', error);
    process.exit(1);
  }
};

createRealUsers();