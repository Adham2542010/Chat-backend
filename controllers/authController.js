import User from '../models/User.js';
import PendingUser from '../models/PendingUser.js';
import { generateToken } from '../utils/jwt.js';
import { sendVerificationEmail } from '../utils/email.js';

export const register = async (req, res) => {
  try {
    console.log('📝 Register request:', req.body);

    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      console.log('❌ Missing fields');
      return res.status(400).json({ message: 'All fields are required' });
    }

    // Check real users and pending users for conflicts
    const existingUser = await User.findOne({ $or: [{ email }, { username }] });
    if (existingUser) {
      console.log('❌ User already exists (real):', existingUser.email);
      return res.status(400).json({ message: 'User already exists with this email or username' });
    }

    const existingPending = await PendingUser.findOne({ $or: [{ email }, { username }] });
    if (existingPending) {
      // Allow re-register: regenerate code and update record
      await PendingUser.deleteOne({ _id: existingPending._id });
    }

    // Hash password using the same cost as User model (12)
    const bcrypt = (await import('bcryptjs')).default;
    const hashed = await bcrypt.hash(password, 12);

    // Generate verification code and TTL 10 minutes
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = new Date(Date.now() + 10 * 60 * 1000);

    // Store pending registration
    await PendingUser.create({
      username,
      email,
      password: hashed,
      verificationCode: code,
      expiresAt: expires
    });

    // Send verification email; if fails, return 500 because we didn't create the real user
    await sendVerificationEmail(email, code);

    console.log('✅ Pending registration created and email sent for:', email);
    return res.status(201).json({
      status: 'pending_verification',
      message: 'Verification code sent to your email. Please verify to complete registration.',
      email
    });
  } catch (error) {
    console.error('❌ Register error:', error);
    return res.status(500).json({ message: 'Error initiating registration', error: error.message });
  }
};

export const login = async (req, res) => {
  try {
    console.log('🔐 Login request:', req.body);
    
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: 'Email and password are required'
      });
    }

    const user = await User.findOne({ email }).select('+password');
    console.log('🔍 Found user:', user ? `${user.username} (role: ${user.role})` : 'None');

    if (!user) {
      console.log('❌ User not found');
      return res.status(401).json({
        message: 'Incorrect email or password'
      });
    }

    // Allow legacy accounts (created before verification feature) to login even if not verified
    // Rule: if isVerified is false BUT there is no pending verification code/expiry, treat as legacy and allow.
    if (!user.isVerified) {
      const hasPendingVerification = !!(user.emailVerificationCode || user.emailVerificationExpires);
      if (hasPendingVerification) {
        console.log('❌ Email not verified for user (pending code exists):', user.email);
        return res.status(403).json({
          message: 'Email not verified. Please verify your email first.'
        });
      } else {
        console.log('⚠️ Unverified but legacy account detected, allowing login:', user.email);
      }
    }

    console.log('🔑 Checking password...');
    const isPasswordCorrect = await user.correctPassword(password, user.password);
    console.log('Password correct:', isPasswordCorrect);

    if (!isPasswordCorrect) {
      console.log('❌ Incorrect password');
      return res.status(401).json({
        message: 'Incorrect email or password'
      });
    }

    // حدث حالة اليوزر لـ online
    await User.findByIdAndUpdate(user._id, { isOnline: true });

    const token = generateToken(user._id);

    console.log('✅ Login successful:', user.username, '- Role:', user.role);
    
    // Fetch full user data including all profile customization
    const fullUser = await User.findById(user._id).select(
      'friends unlockedDecorations bio displayName location website bannerColor bannerColorEnd bannerImage bannerOpacity cardColor cardColorEnd cardOpacity avatarDecoration note'
    );
    
    // Response مع كل البيانات المطلوبة بما فيها الـ role
    res.status(200).json({
      status: 'success',
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        profilePic: user.profilePic,
        isOnline: true,
        role: user.role,
        // Profile customization
        bio: fullUser?.bio || '',
        displayName: fullUser?.displayName || '',
        location: fullUser?.location || '',
        website: fullUser?.website || '',
        bannerColor: fullUser?.bannerColor || '#3b82f6',
        bannerColorEnd: fullUser?.bannerColorEnd || '#06b6d4',
        bannerImage: fullUser?.bannerImage || '',
        bannerOpacity: fullUser?.bannerOpacity ?? 100,
        cardColor: fullUser?.cardColor || '#3b82f6',
        cardColorEnd: fullUser?.cardColorEnd || '#06b6d4',
        cardOpacity: fullUser?.cardOpacity ?? 80,
        avatarDecoration: fullUser?.avatarDecoration || null,
        note: fullUser?.note || null,
        // Friends and decorations
        unlockedDecorations: fullUser?.unlockedDecorations || [],
        friendsCount: fullUser?.friends?.length || 0
      }
    });

  } catch (error) {
    console.error('❌ Login error:', error);
    res.status(500).json({
      message: 'Error logging in',
      error: error.message
    });
  }
};

// Verify email with OTP code
export const verifyEmail = async (req, res) => {
  try {
    const { email, code } = req.body;

    if (!email || !code) {
      return res.status(400).json({ message: 'Email and code are required' });
    }

    // Find pending registration
    const pending = await PendingUser.findOne({ email });
    if (!pending) {
      return res.status(404).json({ message: 'No pending registration found. Please sign up again.' });
    }

    if (pending.expiresAt < new Date()) {
      await PendingUser.deleteOne({ _id: pending._id });
      return res.status(400).json({ message: 'Verification code expired. Please sign up again.' });
    }

    if (pending.verificationCode !== code) {
      return res.status(400).json({ message: 'Invalid verification code' });
    }

    // Double-check no user now exists (race condition)
    const already = await User.findOne({ $or: [{ email }, { username: pending.username }] });
    if (already) {
      await PendingUser.deleteOne({ _id: pending._id });
      return res.status(400).json({ message: 'User already exists. Please login.' });
    }

    // Create the real user with hashed password (User pre-save will not rehash because we assign hashed)
    const user = await User.create({
      username: pending.username,
      email: pending.email,
      password: pending.password,
      isVerified: true
    });

    // Remove pending record
    await PendingUser.deleteOne({ _id: pending._id });

    const token = generateToken(user._id);

    return res.status(200).json({
      status: 'success',
      message: 'Email verified successfully. Account created.',
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        profilePic: user.profilePic || '',
        isOnline: user.isOnline,
        role: user.role,
        // Profile customization (defaults for new user)
        bio: user.bio || '',
        displayName: user.displayName || '',
        location: user.location || '',
        website: user.website || '',
        bannerColor: user.bannerColor || '#3b82f6',
        bannerColorEnd: user.bannerColorEnd || '#06b6d4',
        bannerImage: user.bannerImage || '',
        bannerOpacity: user.bannerOpacity ?? 100,
        cardColor: user.cardColor || '#3b82f6',
        cardColorEnd: user.cardColorEnd || '#06b6d4',
        cardOpacity: user.cardOpacity ?? 80,
        avatarDecoration: user.avatarDecoration || null,
        note: user.note || null,
        // Friends and decorations
        unlockedDecorations: user.unlockedDecorations || [],
        friendsCount: user.friends?.length || 0
      }
    });
  } catch (error) {
    console.error('❌ Verify email error:', error);
    return res.status(500).json({ message: 'Error verifying email', error: error.message });
  }
};

// أضف دالة الـ logout
export const logout = async (req, res) => {
  try {
    console.log('🚪 Logout request');
    
    // في الحقيقة، الـ logout بيكون في الفرونت إند بإزالة التوكن
    // لكن هنا ممكن نحدث حالة المستخدم إذا كان عندنا user من الـ middleware
    if (req.user) {
      await User.findByIdAndUpdate(req.user.id, {
        isOnline: false,
        lastSeen: new Date()
      });
      console.log('✅ User status updated:', req.user.email);
    }

    res.status(200).json({
      status: 'success',
      message: 'Logged out successfully'
    });
  } catch (error) {
    console.error('❌ Logout error:', error);
    res.status(500).json({
      message: 'Error logging out',
      error: error.message
    });
  }
};

// Change/reset password for logged-in users
export const resetPassword = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const { currentPassword, newPassword } = req.body || {};

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current and new password are required' });
    }

    // Enforce strong password policy (min 8, upper, lower, number, special)
    const strong = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
    if (!strong.test(newPassword)) {
      return res.status(400).json({ message: 'Password does not meet complexity requirements' });
    }

    const user = await User.findById(userId).select('+password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    const isCurrentValid = await user.correctPassword(currentPassword, user.password);
    if (!isCurrentValid) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    user.password = newPassword; // will be hashed by pre-save hook
    await user.save();

    // Optionally, issue a new token
    const token = generateToken(user._id);

    return res.status(200).json({
      status: 'success',
      message: 'Password updated successfully',
      token
    });
  } catch (error) {
    console.error('❌ Reset password error:', error);
    return res.status(500).json({ message: 'Failed to update password', error: error.message });
  }
};
