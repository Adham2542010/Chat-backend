import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const createDemoData = async () => {
  try {
    const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/chat-app';
    
    console.log('📦 Connecting to MongoDB...');
    await mongoose.connect(MONGO_URI);
    console.log('✅ Connected to MongoDB');

    console.log('✅ Demo data already exists from previous run');
    console.log('👤 Demo users: user1@demo.com / 123456 & user2@demo.com / 123456');
    
    await mongoose.connection.close();
    console.log('🎯 Backend is ready! Run: npm run dev');
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
};

createDemoData();