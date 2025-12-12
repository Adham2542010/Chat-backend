import User from '../models/User.js';
import FriendRequest from '../models/FriendRequest.js';

// Send friend request
export const sendFriendRequest = async (req, res) => {
  try {
    const { targetUserId } = req.body;
    const fromUserId = req.user.id;

    if (!targetUserId) {
      return res.status(400).json({ message: 'targetUserId is required' });
    }

    if (targetUserId === fromUserId) {
      return res.status(400).json({ message: 'Cannot send friend request to yourself' });
    }

    // Check if target user exists
    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Check if already friends
    const currentUser = await User.findById(fromUserId);
    if (currentUser.friends?.includes(targetUserId)) {
      return res.status(400).json({ message: 'Already friends with this user' });
    }

    // Check if blocked by target user
    if (targetUser.blockedUsers?.includes(fromUserId)) {
      return res.status(403).json({ message: 'Cannot send friend request to this user' });
    }

    // Check if pending request already exists
    const pendingRequest = await FriendRequest.findOne({
      $or: [
        { from: fromUserId, to: targetUserId },
        { from: targetUserId, to: fromUserId }
      ],
      status: 'pending'
    });

    if (pendingRequest) {
      return res.status(400).json({ message: 'Friend request already exists' });
    }

    // Check for previous rejected request from this user to target
    const previousRequest = await FriendRequest.findOne({
      from: fromUserId,
      to: targetUserId,
      status: 'rejected'
    });

    let friendRequest;
    if (previousRequest) {
      // Reuse the existing request, reset to pending
      previousRequest.status = 'pending';
      previousRequest.updatedAt = new Date();
      await previousRequest.save();
      friendRequest = previousRequest;
    } else {
      friendRequest = await FriendRequest.create({
        from: fromUserId,
        to: targetUserId
      });
    }

    await friendRequest.populate('from', 'username profilePic displayName');
    await friendRequest.populate('to', 'username profilePic displayName');

    // Emit socket event for real-time notification
    const io = req.app.get('io');
    if (io) {
      io.to(`user_${targetUserId}`).emit('friend_request_received', friendRequest);
    }

    res.status(201).json(friendRequest);
  } catch (error) {
    console.error('❌ Error sending friend request:', error);
    res.status(500).json({ message: 'Failed to send friend request' });
  }
};


// Accept friend request
export const acceptFriendRequest = async (req, res) => {
  try {
    const { requestId } = req.params;
    const userId = req.user.id;

    const friendRequest = await FriendRequest.findById(requestId);
    if (!friendRequest) {
      return res.status(404).json({ message: 'Friend request not found' });
    }

    if (friendRequest.to.toString() !== userId) {
      return res.status(403).json({ message: 'Not authorized to accept this request' });
    }

    if (friendRequest.status !== 'pending') {
      return res.status(400).json({ message: 'Request already processed' });
    }

    // Update request status
    friendRequest.status = 'accepted';
    await friendRequest.save();

    // Add each user to the other's friends list
    await User.findByIdAndUpdate(friendRequest.from, {
      $addToSet: { friends: friendRequest.to }
    });
    await User.findByIdAndUpdate(friendRequest.to, {
      $addToSet: { friends: friendRequest.from }
    });

    await friendRequest.populate('from', 'username profilePic displayName');
    await friendRequest.populate('to', 'username profilePic displayName');

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.to(`user_${friendRequest.from._id}`).emit('friend_request_accepted', friendRequest);
    }

    res.json(friendRequest);
  } catch (error) {
    console.error('❌ Error accepting friend request:', error);
    res.status(500).json({ message: 'Failed to accept friend request' });
  }
};

// Reject friend request
export const rejectFriendRequest = async (req, res) => {
  try {
    const { requestId } = req.params;
    const userId = req.user.id;

    const friendRequest = await FriendRequest.findById(requestId);
    if (!friendRequest) {
      return res.status(404).json({ message: 'Friend request not found' });
    }

    if (friendRequest.to.toString() !== userId) {
      return res.status(403).json({ message: 'Not authorized to reject this request' });
    }

    if (friendRequest.status !== 'pending') {
      return res.status(400).json({ message: 'Request already processed' });
    }

    friendRequest.status = 'rejected';
    friendRequest.rejectionCount = (friendRequest.rejectionCount || 0) + 1;
    await friendRequest.save();

    // Return rejection count so frontend can show block option after 4 rejections
    res.json({ 
      message: 'Friend request rejected',
      rejectionCount: friendRequest.rejectionCount,
      fromUserId: friendRequest.from.toString()
    });
  } catch (error) {
    console.error('❌ Error rejecting friend request:', error);
    res.status(500).json({ message: 'Failed to reject friend request' });
  }
};

// Cancel sent friend request
export const cancelFriendRequest = async (req, res) => {
  try {
    const { requestId } = req.params;
    const userId = req.user.id;

    const friendRequest = await FriendRequest.findById(requestId);
    if (!friendRequest) {
      return res.status(404).json({ message: 'Friend request not found' });
    }

    if (friendRequest.from.toString() !== userId) {
      return res.status(403).json({ message: 'Not authorized to cancel this request' });
    }

    if (friendRequest.status !== 'pending') {
      return res.status(400).json({ message: 'Request already processed' });
    }

    await FriendRequest.findByIdAndDelete(requestId);

    res.json({ message: 'Friend request cancelled' });
  } catch (error) {
    console.error('❌ Error cancelling friend request:', error);
    res.status(500).json({ message: 'Failed to cancel friend request' });
  }
};

// Get pending friend requests (received)
export const getPendingRequests = async (req, res) => {
  try {
    const userId = req.user.id;

    const requests = await FriendRequest.find({
      to: userId,
      status: 'pending'
    })
    .populate('from', 'username profilePic isOnline displayName')
    .sort({ createdAt: -1 });

    // Include rejectionCount in response
    const requestsWithCount = requests.map(r => ({
      ...r.toObject(),
      rejectionCount: r.rejectionCount || 0
    }));

    res.json(requestsWithCount);
  } catch (error) {
    console.error('❌ Error fetching pending requests:', error);
    res.status(500).json({ message: 'Failed to fetch pending requests' });
  }
};

// Get sent friend requests
export const getSentRequests = async (req, res) => {
  try {
    const userId = req.user.id;

    const requests = await FriendRequest.find({
      from: userId,
      status: 'pending'
    })
    .populate('to', 'username profilePic isOnline displayName')
    .sort({ createdAt: -1 });

    res.json(requests);
  } catch (error) {
    console.error('❌ Error fetching sent requests:', error);
    res.status(500).json({ message: 'Failed to fetch sent requests' });
  }
};

// Get friends list
export const getFriends = async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await User.findById(userId)
      .populate('friends', 'username profilePic isOnline lastSeen note displayName avatarDecoration');

    res.json(user?.friends || []);
  } catch (error) {
    console.error('❌ Error fetching friends:', error);
    res.status(500).json({ message: 'Failed to fetch friends' });
  }
};

// Remove friend
export const removeFriend = async (req, res) => {
  try {
    const { friendId } = req.params;
    const userId = req.user.id;

    // Remove from both users' friends lists
    await User.findByIdAndUpdate(userId, {
      $pull: { friends: friendId }
    });
    await User.findByIdAndUpdate(friendId, {
      $pull: { friends: userId }
    });

    // Delete any friend request between them
    await FriendRequest.deleteMany({
      $or: [
        { from: userId, to: friendId },
        { from: friendId, to: userId }
      ]
    });

    res.json({ message: 'Friend removed' });
  } catch (error) {
    console.error('❌ Error removing friend:', error);
    res.status(500).json({ message: 'Failed to remove friend' });
  }
};

// Get friendship status with a user
export const getFriendshipStatus = async (req, res) => {
  try {
    const { targetUserId } = req.params;
    const userId = req.user.id;

    const user = await User.findById(userId);
    const isFriend = user?.friends?.some(id => id.toString() === targetUserId) || false;

    if (isFriend) {
      return res.json({ status: 'friends' });
    }

    // Check for pending request
    const pendingRequest = await FriendRequest.findOne({
      $or: [
        { from: userId, to: targetUserId },
        { from: targetUserId, to: userId }
      ],
      status: 'pending'
    });

    if (pendingRequest) {
      if (pendingRequest.from.toString() === userId) {
        return res.json({ status: 'request_sent', requestId: pendingRequest._id });
      } else {
        return res.json({ 
          status: 'request_received', 
          requestId: pendingRequest._id,
          rejectionCount: pendingRequest.rejectionCount || 0
        });
      }
    }

    // Check for rejected request (to know rejection count for re-sending)
    const rejectedRequest = await FriendRequest.findOne({
      from: userId,
      to: targetUserId,
      status: 'rejected'
    });

    if (rejectedRequest) {
      return res.json({ 
        status: 'rejected', 
        rejectionCount: rejectedRequest.rejectionCount || 0 
      });
    }

    res.json({ status: 'none' });
  } catch (error) {
    console.error('❌ Error getting friendship status:', error);
    res.status(500).json({ message: 'Failed to get friendship status' });
  }
};

// Get rejection count for a specific user pair
export const getRejectionCount = async (req, res) => {
  try {
    const { targetUserId } = req.params;
    const userId = req.user.id;

    const request = await FriendRequest.findOne({
      from: targetUserId,
      to: userId
    });

    res.json({ rejectionCount: request?.rejectionCount || 0 });
  } catch (error) {
    console.error('❌ Error getting rejection count:', error);
    res.status(500).json({ message: 'Failed to get rejection count' });
  }
};
