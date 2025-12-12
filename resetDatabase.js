import mongoose from 'mongoose';
import User from './models/User.js';
import Conversation from './models/Conversation.js';
import Message from './models/Message.js';
import dotenv from 'dotenv';

dotenv.config();

const resetDatabase = async () => {
  try {
    const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/chat-app';
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connected to MongoDB');

    // مسح كل البيانات
    console.log('🗑️ Deleting all data...');
    
    const deletedUsers = await User.deleteMany({});
    console.log(`✅ Deleted ${deletedUsers.deletedCount} users`);
    
    const deletedConversations = await Conversation.deleteMany({});
    console.log(`✅ Deleted ${deletedConversations.deletedCount} conversations`);
    
    const deletedMessages = await Message.deleteMany({});
    console.log(`✅ Deleted ${deletedMessages.deletedCount} messages`);

    // أنشئ يوزرز جديدة
    console.log('\n👥 Creating new users...');
    
    const users = [
      {
        username: 'admin',
        email: 'admin@chat.com',
        password: 'admin123',
        role: 'admin',
        profilePic: '',
        isOnline: false
      },
      {
        username: 'ahmed',
        email: 'ahmed@example.com',
        password: '123456',
        role: 'user',
        profilePic: '',
        isOnline: true
      },
      {
        username: 'sara',
        email: 'sara@example.com',
        password: '123456',
        role: 'user',
        profilePic: '',
        isOnline: false
      },
      {
        username: 'mohamed',
        email: 'mohamed@example.com',
        password: '123456',
        role: 'user',
        profilePic: '',
        isOnline: true
      },
      {
        username: 'lina',
        email: 'lina@example.com',
        password: '123456',
        role: 'user',
        profilePic: '',
        isOnline: false
      }
    ];

    for (const userData of users) {
      await User.create(userData);
      console.log(`✅ Created user: ${userData.username} (${userData.role})`);
    }

    console.log('\n🎉 Database reset completed successfully!');
    console.log('\n📋 User Credentials:');
    console.log('====================');
    users.forEach(user => {
      console.log(`👤 ${user.username} (${user.role})`);
      console.log(`   📧 Email: ${user.email}`);
      console.log(`   🔑 Password: ${user.password}`);
      console.log('   ---');
    });

    console.log('\n🚀 You can now login with any of these accounts!');

    await mongoose.connection.close();
    
  } catch (error) {
    console.error('❌ Error resetting database:', error);
    process.exit(1);
  }
};

resetDatabase();