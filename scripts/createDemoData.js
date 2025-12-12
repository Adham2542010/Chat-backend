const mongoose = require('mongoose');

// Import models using require
const User = require('../models/User.js');
const Conversation = require('../models/Conversation.js');

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const createDemoData = async () => {
  try {
    const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/chat-app';
    
    if (!MONGO_URI) {
      throw new Error('MONGO_URI is not defined in environment variables');
    }

    console.log('Connecting to MongoDB:', MONGO_URI);
    
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connected to MongoDB');

    // إنشاء مستخدمين تجريبيين إذا مش موجودين
    let demoUser1 = await User.findOne({ email: 'user1@demo.com' });
    let demoUser2 = await User.findOne({ email: 'user2@demo.com' });

    if (!demoUser1) {
      demoUser1 = await User.create({
        username: 'demouser1',
        email: 'user1@demo.com',
        password: '123456'
      });
      console.log('✅ Created demo user 1:', demoUser1.email);
    } else {
      console.log('✅ Demo user 1 already exists:', demoUser1.email);
    }

    if (!demoUser2) {
      demoUser2 = await User.create({
        username: 'demouser2', 
        email: 'user2@demo.com',
        password: '123456'
      });
      console.log('✅ Created demo user 2:', demoUser2.email);
    } else {
      console.log('✅ Demo user 2 already exists:', demoUser2.email);
    }

    // إنشاء محادثة تجريبية
    const existingConversation = await Conversation.findOne({
      participants: { $all: [demoUser1._id, demoUser2._id] }
    });

    let conversation;

    if (!existingConversation) {
      conversation = await Conversation.create({
        participants: [demoUser1._id, demoUser2._id]
      });
      console.log('✅ Created demo conversation:', conversation._id);
    } else {
      conversation = existingConversation;
      console.log('✅ Demo conversation already exists:', conversation._id);
    }

    // عرض المعلومات المهمة
    console.log('\n🎯 IMPORTANT: Copy these IDs for testing:');
    console.log('=========================================');
    console.log(`Demo User 1 ID: ${demoUser1._id}`);
    console.log(`Demo User 2 ID: ${demoUser2._id}`);
    console.log(`Demo Conversation ID: ${conversation._id}`);
    console.log('=========================================\n');

    console.log('✅ Demo data created successfully!');
    
  } catch (error) {
    console.error('❌ Error creating demo data:', error.message);
    process.exit(1);
  } finally {
    await mongoose.connection.close();
    console.log('📦 MongoDB connection closed');
  }
};

createDemoData();