import User from '../models/User.js';

// Get current authenticated user
export const getCurrentUser = async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('username email profilePic isOnline lastSeen note role isVerified blockedUsers bio displayName location website bannerColor bannerColorEnd bannerImage bannerOpacity cardColor cardColorEnd cardOpacity avatarDecoration unlockedDecorations friends createdAt profileSong');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      _id: user._id,
      username: user.username,
      email: user.email,
      profilePic: user.profilePic,
      isOnline: user.isOnline,
      lastSeen: user.lastSeen,
      note: user.note,
      role: user.role,
      isVerified: user.isVerified,
      blockedUsers: user.blockedUsers,
      bio: user.bio,
      displayName: user.displayName,
      location: user.location,
      website: user.website,
      bannerColor: user.bannerColor,
      bannerColorEnd: user.bannerColorEnd,
      bannerImage: user.bannerImage,
      bannerOpacity: user.bannerOpacity,
      cardColor: user.cardColor,
      cardColorEnd: user.cardColorEnd,
      cardOpacity: user.cardOpacity,
      avatarDecoration: user.avatarDecoration,
      unlockedDecorations: user.unlockedDecorations || [],
      friendsCount: user.friends?.length || 0,
      createdAt: user.createdAt,
      profileSong: user.profileSong || null
    });
  } catch (error) {
    console.error('❌ Error fetching current user:', error);
    res.status(500).json({ message: 'Error fetching user' });
  }
};

export const getAllUsers = async (req, res) => {
  try {
    console.log('🔍 Fetching all users for:', req.user.username);
    
    // Get current user's blocked list
    const currentUser = await User.findById(req.user.id).select('blockedUsers');
    const myBlockedUsers = currentUser?.blockedUsers || [];
    
    // Get all users except:
    // 1. Current user
    // 2. Users who blocked current user
    // 3. Users that current user has blocked
    const users = await User.find({ 
      _id: { 
        $ne: req.user.id,
        $nin: myBlockedUsers // Exclude users I blocked
      },
      blockedUsers: { $ne: req.user.id } // Exclude users who blocked me
    })
      .select('username email profilePic isOnline lastSeen note displayName avatarDecoration')
      .sort({ username: 1 });
      
    console.log('✅ Found users:', users.length);
    
    res.json(users);
  } catch (error) {
    console.error('❌ Error fetching users:', error);
    res.status(500).json({ message: 'Error fetching users' });
  }
};

export const searchUsers = async (req, res) => {
  try {
    const { query } = req.query;
    
    console.log('🔍 Searching users for:', query);
    
    // Get current user's blocked list
    const currentUser = await User.findById(req.user.id).select('blockedUsers');
    const myBlockedUsers = currentUser?.blockedUsers || [];
    
    const users = await User.find({
      _id: { 
        $ne: req.user.id,
        $nin: myBlockedUsers // Exclude users I blocked
      },
      blockedUsers: { $ne: req.user.id }, // Exclude users who blocked me
      $or: [
        { username: { $regex: query, $options: 'i' } },
        { email: { $regex: query, $options: 'i' } },
        { displayName: { $regex: query, $options: 'i' } }
      ]
    })
    .select('username email profilePic isOnline lastSeen note displayName avatarDecoration')
    .sort({ username: 1 });
    
    res.json(users);
  } catch (error) {
    console.error('❌ Error searching users:', error);
    res.status(500).json({ message: 'Error searching users' });
  }
};

export const blockUser = async (req, res) => {
  try {
    const { targetUserId } = req.body;
    const userId = req.user.id;
    
    if (!targetUserId) return res.status(400).json({ message: 'targetUserId is required' });
    
    // 1. Add user to blocked list
    const user = await User.findByIdAndUpdate(
      userId,
      { $addToSet: { blockedUsers: targetUserId } },
      { new: true }
    ).select('blockedUsers friends');
    
    // 2. Check if they are friends and remove friendship
    const wasFriend = user.friends?.some(id => id.toString() === targetUserId);
    if (wasFriend) {
      // Remove from both users' friends lists
      await User.findByIdAndUpdate(userId, {
        $pull: { friends: targetUserId }
      });
      await User.findByIdAndUpdate(targetUserId, {
        $pull: { friends: userId }
      });
    }
    
    // 3. Delete any pending friend requests between them
    const FriendRequest = (await import('../models/FriendRequest.js')).default;
    await FriendRequest.deleteMany({
      $or: [
        { from: userId, to: targetUserId },
        { from: targetUserId, to: userId }
      ]
    });
    
    // 4. Get updated blocked users list
    const updatedUser = await User.findById(userId).select('blockedUsers');
    
    console.log(`✅ User ${userId} blocked ${targetUserId}. Was friend: ${wasFriend}`);
    
    res.json({ 
      blockedUsers: updatedUser.blockedUsers,
      removedFriend: wasFriend 
    });
  } catch (error) {
    console.error('❌ Error blocking user:', error);
    res.status(500).json({ message: 'Failed to block user' });
  }
};

export const unblockUser = async (req, res) => {
  try {
    const { targetUserId } = req.body;
    if (!targetUserId) return res.status(400).json({ message: 'targetUserId is required' });
    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $pull: { blockedUsers: targetUserId } },
      { new: true }
    ).select('blockedUsers');
    res.json({ blockedUsers: user.blockedUsers });
  } catch (error) {
    console.error('❌ Error unblocking user:', error);
    res.status(500).json({ message: 'Failed to unblock user' });
  }
};

export const getBlockedUsers = async (req, res) => {
  try {
    const me = await User.findById(req.user.id).select('blockedUsers');
    res.json({ blockedUsers: me?.blockedUsers || [] });
  } catch (error) {
    console.error('❌ Error getting blocked users:', error);
    res.status(500).json({ message: 'Failed to get blocked users' });
  }
};

export const getBlockRelationship = async (req, res) => {
  try {
    const { targetUserId } = req.params;
    if (!targetUserId) return res.status(400).json({ message: 'targetUserId is required' });

    const me = await User.findById(req.user.id).select('blockedUsers');
    const other = await User.findById(targetUserId).select('blockedUsers');

    const iBlocked = me?.blockedUsers?.some(id => id.toString() === targetUserId) || false;
    const blockedMe = other?.blockedUsers?.some(id => id.toString() === req.user.id) || false;

    res.json({ iBlocked, blockedMe });
  } catch (error) {
    console.error('❌ Error getting block relationship:', error);
    res.status(500).json({ message: 'Failed to get block relationship' });
  }
};

// Get single user by ID with lastSeen
export const getUserById = async (req, res) => {
  try {
    const id = req.params.id || req.params.userId;
    if (!id) return res.status(400).json({ message: 'User id is required' });

    const user = await User.findById(id).select('username email profilePic isOnline lastSeen note bio displayName location website bannerColor bannerColorEnd bannerImage bannerOpacity cardColor cardColorEnd cardOpacity avatarDecoration createdAt friends role profileSong');
    if (!user) return res.status(404).json({ message: 'User not found' });

    // Return user data with friendsCount
    res.json({
      ...user.toObject(),
      friendsCount: user.friends?.length || 0
    });
  } catch (error) {
    console.error('❌ Error fetching user by id:', error);
    res.status(500).json({ message: 'Error fetching user' });
  }
};

// Update user profile
export const updateProfile = async (req, res) => {
  try {
    const { bio, displayName, location, website, bannerColor, bannerColorEnd, bannerImage, bannerOpacity, cardColor, cardColorEnd, cardOpacity } = req.body;
    
    const updateData = {};
    const colorRegex = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
    
    if (bio !== undefined) {
      updateData.bio = (bio || '').toString().trim().slice(0, 200);
    }
    if (displayName !== undefined) {
      updateData.displayName = (displayName || '').toString().trim().slice(0, 50);
    }
    if (location !== undefined) {
      updateData.location = (location || '').toString().trim().slice(0, 100);
    }
    if (website !== undefined) {
      updateData.website = (website || '').toString().trim().slice(0, 200);
    }
    if (bannerColor !== undefined) {
      if (colorRegex.test(bannerColor)) {
        updateData.bannerColor = bannerColor;
      }
    }
    if (bannerColorEnd !== undefined) {
      if (colorRegex.test(bannerColorEnd)) {
        updateData.bannerColorEnd = bannerColorEnd;
      }
    }
    if (bannerImage !== undefined) {
      // Allow empty string to clear banner image
      updateData.bannerImage = (bannerImage || '').toString().trim();
    }
    if (bannerOpacity !== undefined) {
      const opacity = parseInt(bannerOpacity, 10);
      if (!isNaN(opacity) && opacity >= 30 && opacity <= 100) {
        updateData.bannerOpacity = opacity;
      }
    }
    if (cardColor !== undefined) {
      if (colorRegex.test(cardColor)) {
        updateData.cardColor = cardColor;
      }
    }
    if (cardColorEnd !== undefined) {
      if (colorRegex.test(cardColorEnd)) {
        updateData.cardColorEnd = cardColorEnd;
      }
    }
    if (cardOpacity !== undefined) {
      const opacity = parseInt(cardOpacity, 10);
      if (!isNaN(opacity) && opacity >= 20 && opacity <= 100) {
        updateData.cardOpacity = opacity;
      }
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      updateData,
      { new: true }
    ).select('bio displayName location website bannerColor bannerColorEnd bannerImage bannerOpacity cardColor cardColorEnd cardOpacity');

    res.json(user);
  } catch (error) {
    console.error('❌ Error updating profile:', error);
    res.status(500).json({ message: 'Failed to update profile' });
  }
};

// Update avatar decoration
export const updateAvatarDecoration = async (req, res) => {
  try {
    const { avatarDecoration } = req.body;
    
    // Allow null/empty to remove decoration, or a valid path
    const decorationValue = avatarDecoration && typeof avatarDecoration === 'string' 
      ? avatarDecoration.trim() 
      : null;

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { avatarDecoration: decorationValue },
      { new: true }
    ).select('avatarDecoration');

    res.json({ avatarDecoration: user?.avatarDecoration || null });
  } catch (error) {
    console.error('❌ Error updating avatar decoration:', error);
    res.status(500).json({ message: 'Failed to update avatar decoration' });
  }
};

// Update profile song
export const updateProfileSong = async (req, res) => {
  try {
    const { profileSong } = req.body;
    
    console.log('🎵 Updating profile song:', profileSong);
    
    // Allow null to remove song, or a valid song object
    const songValue = profileSong && typeof profileSong === 'object' 
      ? {
          id: profileSong.id,
          title: profileSong.title,
          artist: profileSong.artist,
          cover: profileSong.cover,
          preview: profileSong.preview
        }
      : null;

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $set: { profileSong: songValue } },
      { new: true }
    ).select('profileSong');

    console.log('🎵 Saved profile song:', user?.profileSong);

    res.json({ profileSong: user?.profileSong || null });
  } catch (error) {
    console.error('❌ Error updating profile song:', error);
    res.status(500).json({ message: 'Failed to update profile song' });
  }
};

// Get unlocked decorations for current user
export const getUnlockedDecorations = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('unlockedDecorations friends');
    const friendsCount = user?.friends?.length || 0;
    const currentTier = Math.min(friendsCount + 1, 9);
    
    res.json({ 
      unlockedDecorations: user?.unlockedDecorations || [],
      currentTier,
      friendsCount
    });
  } catch (error) {
    console.error('❌ Error getting unlocked decorations:', error);
    res.status(500).json({ message: 'Failed to get unlocked decorations' });
  }
};

// Unlock decorations for a specific tier
export const unlockDecorationsForTier = async (req, res) => {
  try {
    const { tier, decorations } = req.body;
    
    console.log('🎨 Unlock decorations request:', { tier, decorations });
    
    if (!tier || !decorations || !Array.isArray(decorations)) {
      return res.status(400).json({ message: 'tier and decorations array are required' });
    }
    
    const tierIndex = tier - 1; // tier 1 = index 0
    
    const user = await User.findById(req.user.id).select('unlockedDecorations');
    // Deep clone the array to avoid mutation issues
    let unlockedDecorations = JSON.parse(JSON.stringify(user?.unlockedDecorations || []));
    
    console.log('🎨 Current unlocked decorations:', unlockedDecorations);
    
    // Ensure array is large enough
    while (unlockedDecorations.length <= tierIndex) {
      unlockedDecorations.push([]);
    }
    
    // Set decorations for this tier
    unlockedDecorations[tierIndex] = [...decorations];
    
    console.log('🎨 New unlocked decorations:', unlockedDecorations);
    
    const updatedUser = await User.findByIdAndUpdate(
      req.user.id,
      { $set: { unlockedDecorations: unlockedDecorations } },
      { new: true }
    ).select('unlockedDecorations');
    
    console.log('🎨 Saved unlocked decorations:', updatedUser?.unlockedDecorations);
    
    res.json({ unlockedDecorations: updatedUser?.unlockedDecorations || [] });
  } catch (error) {
    console.error('❌ Error unlocking decorations:', error);
    res.status(500).json({ message: 'Failed to unlock decorations' });
  }
};

// Lock decorations for a specific tier (when tier is lost)
export const lockDecorationsForTier = async (req, res) => {
  try {
    const { tier } = req.body;
    
    if (!tier) {
      return res.status(400).json({ message: 'tier is required' });
    }
    
    const tierIndex = tier - 1;
    
    const user = await User.findById(req.user.id).select('unlockedDecorations avatarDecoration');
    let unlockedDecorations = user?.unlockedDecorations || [];
    
    // Get decorations that will be locked
    const lockedDecorations = unlockedDecorations[tierIndex] || [];
    
    // Remove decorations for this tier and all higher tiers
    unlockedDecorations = unlockedDecorations.slice(0, tierIndex);
    
    // If current avatar decoration is in locked decorations, reset it
    let avatarDecoration = user?.avatarDecoration;
    if (avatarDecoration && lockedDecorations.includes(avatarDecoration)) {
      avatarDecoration = null;
    }
    
    const updatedUser = await User.findByIdAndUpdate(
      req.user.id,
      { unlockedDecorations, avatarDecoration },
      { new: true }
    ).select('unlockedDecorations avatarDecoration');
    
    res.json({ 
      unlockedDecorations: updatedUser?.unlockedDecorations || [],
      lockedDecorations,
      avatarDecoration: updatedUser?.avatarDecoration
    });
  } catch (error) {
    console.error('❌ Error locking decorations:', error);
    res.status(500).json({ message: 'Failed to lock decorations' });
  }
};

// Update current user's short note (Instagram-like)
export const updateNote = async (req, res) => {
  try {
    const rawText = (req.body.text ?? '').toString();
    const trimmed = rawText.trim().slice(0, 60);

    let noteUpdate;
    if (!trimmed) {
      noteUpdate = { text: '', createdAt: null, expiresAt: null };
    } else {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24h
      noteUpdate = { text: trimmed, createdAt: now, expiresAt };
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { note: noteUpdate },
      { new: true }
    ).select('note');

    res.json({ note: user?.note || null });
  } catch (error) {
    console.error('❌ Error updating user note:', error);
    res.status(500).json({ message: 'Failed to update note' });
  }
};