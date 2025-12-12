import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';
import User from '../models/User.js';

// Helper to create system messages
const createSystemMessage = async (conversationId, content) => {
  try {
    // Use the first admin or first participant as sender for system messages
    const conv = await Conversation.findById(conversationId);
    if (!conv) return null;
    
    const systemSender = conv.groupAdmin || conv.participants[0];
    const message = await Message.create({
      conversation: conversationId,
      sender: systemSender,
      content,
      type: 'system'
    });
    
    // Update conversation last message
    await Conversation.findByIdAndUpdate(conversationId, {
      lastMessage: message._id,
      updatedAt: new Date()
    });
    
    return message;
  } catch (error) {
    console.error('Error creating system message:', error);
    return null;
  }
};

// Helpers - Optimized with parallel population
const populateConversation = async (conv) => {
  if (!conv) return conv;
  
  // Populate in parallel for better performance
  const populatePromises = [
    conv.populate('participants', 'username profilePic isOnline email displayName')
  ];
  
  if (conv.groupAdmin) {
    populatePromises.push(conv.populate('groupAdmin', 'username profilePic isOnline email displayName'));
  }
  
  if (conv.lastMessage) {
    populatePromises.push(conv.populate('lastMessage'));
  }
  
  await Promise.all(populatePromises);
  return conv;
};

const isAdminUser = (conv, userId) => {
  if (!conv?.isGroup) return false;
  const uid = userId?.toString();
  if (!uid) return false;
  const owner = conv.groupAdmin?.toString() === uid;
  const coAdmin = Array.isArray(conv.groupAdmins) && conv.groupAdmins.some(a => a?.toString() === uid);
  return owner || coAdmin;
};

const ensureAdmin = (conv, userId) => {
  if (!conv.isGroup) throw new Error('Not a group');
  if (!isAdminUser(conv, userId)) {
    const err = new Error('Not authorized: admin only');
    err.status = 403;
    throw err;
  }
};

export const createGroup = async (req, res) => {
  try {
    const userId = req.user.id;
    const { name, memberIds = [], photo } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Group name is required' });
    }

    // Ensure creator is included and unique participants
    const uniqueIds = Array.from(new Set([userId, ...memberIds.map(String)]));

    // Validate users exist
    const users = await User.find({ _id: { $in: uniqueIds } }, '_id');
    if (users.length !== uniqueIds.length) {
      return res.status(400).json({ message: 'One or more users do not exist' });
    }

    const conv = await Conversation.create({
      participants: uniqueIds,
      isGroup: true,
      groupName: name.trim(),
      groupPhoto: photo || undefined,
      groupAdmin: userId,
      groupAdmins: [userId] // Creator is also added to groupAdmins array
    });

    await populateConversation(conv);

    // Emit realtime to members (optional)
    try {
      const io = req.app.get('io');
      uniqueIds.forEach(uid => {
        io.to(`user_${uid}`).emit('group_created', conv);
      });
    } catch (_) {}

    return res.status(201).json(conv);
  } catch (error) {
    console.error('❌ createGroup error:', error);
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to create group' });
  }
};

export const getMyGroups = async (req, res) => {
  try {
    const userId = req.user.id;
    const { archived, limit = 50, skip = 0 } = req.query;

    const filter = {
      participants: userId,
      isGroup: true
    };

    // Type-specific archive filtering
    if (archived === 'true') {
      filter.archived = true;
    } else {
      filter.archived = { $ne: true };
    }

    const limitNum = Math.min(parseInt(limit, 10) || 50, 100);
    const skipNum = parseInt(skip, 10) || 0;

    // Optimized query with lean() and limited field selection
    const groups = await Conversation.find(filter)
      .select('_id participants lastMessage updatedAt archived isGroup groupName groupPhoto groupAdmin groupAdmins')
      .populate('participants', 'username profilePic isOnline displayName')
      .populate({
        path: 'lastMessage',
        select: '_id content sender createdAt attachment type isDeleted',
        populate: { path: 'sender', select: 'username displayName' }
      })
      .sort({ updatedAt: -1 })
      .limit(limitNum)
      .skip(skipNum)
      .lean();

    const totalCount = await Conversation.countDocuments(filter);

    return res.json({
      groups,
      hasMore: skipNum + groups.length < totalCount,
      totalCount
    });
  } catch (error) {
    console.error('❌ getMyGroups error:', error);
    return res.status(500).json({ message: 'Failed to fetch groups' });
  }
};

export const getGroupById = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });
    if (!conv.participants.map(p => p.toString()).includes(userId)) {
      return res.status(403).json({ message: 'Not a member of this group' });
    }

    await populateConversation(conv);
    return res.json(conv);
  } catch (error) {
    console.error('❌ getGroupById error:', error);
    return res.status(500).json({ message: 'Failed to fetch group' });
  }
};

export const updateGroup = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { name, photo } = req.body;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });
    ensureAdmin(conv, userId);

    if (typeof name === 'string') conv.groupName = name.trim();
    if (typeof photo === 'string') conv.groupPhoto = photo;
    await conv.save();

    await populateConversation(conv);

    try {
      const io = req.app.get('io');
      conv.participants.forEach(uid => {
        const idStr = uid._id ? uid._id.toString() : uid.toString();
        io.to(`user_${idStr}`).emit('group_updated', conv);
      });
    } catch (_) {}

    return res.json(conv);
  } catch (error) {
    console.error('❌ updateGroup error:', error);
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to update group' });
  }
};

export const addMembers = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params; // group id
    const { memberIds = [] } = req.body;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });
    ensureAdmin(conv, userId);

    const current = conv.participants.map(p => p.toString());
    const toAdd = memberIds.map(String).filter(uid => !current.includes(uid));
    if (toAdd.length === 0) return res.json(await populateConversation(conv));

    // Validate users
    const users = await User.find({ _id: { $in: toAdd } }, '_id');
    if (users.length !== toAdd.length) return res.status(400).json({ message: 'Some users do not exist' });

    conv.participants.push(...toAdd);
    await conv.save();

    await populateConversation(conv);

    try {
      const io = req.app.get('io');
      // Notify existing members
      conv.participants.forEach(uid => {
        const idStr = uid._id ? uid._id.toString() : uid.toString();
        io.to(`user_${idStr}`).emit('group_members_added', { group: conv, added: toAdd });
      });
    } catch (_) {}

    return res.json(conv);
  } catch (error) {
    console.error('❌ addMembers error:', error);
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to add members' });
  }
};

export const removeMember = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id, userId: targetId } = req.params;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });
    ensureAdmin(conv, userId);

    const actorIsOwner = conv.groupAdmin?.toString() === userId.toString();
    const targetIsModerator = Array.isArray(conv.groupAdmins) && conv.groupAdmins.some(a => a?.toString() === targetId.toString());
    if (!actorIsOwner && targetIsModerator) {
      return res.status(403).json({ message: 'Moderators cannot remove admins or moderators' });
    }

    if (conv.groupAdmin?.toString() === targetId.toString()) {
      return res.status(400).json({ message: 'Cannot remove group admin' });
    }

    const before = conv.participants.length;
    conv.participants = conv.participants.filter(p => p.toString() !== targetId.toString());
    if (conv.participants.length === before) return res.status(404).json({ message: 'User not in group' });

    // Also remove from groupAdmins if they were a co-admin
    if (Array.isArray(conv.groupAdmins)) {
      conv.groupAdmins = conv.groupAdmins.filter(a => a?.toString() !== targetId.toString());
    }

    await conv.save();
    await populateConversation(conv);

    // Create system message
    const actor = await User.findById(userId, 'username');
    const target = await User.findById(targetId, 'username');
    if (actor && target) {
      const systemMessage = await createSystemMessage(id, `${actor.username} removed ${target.username} from the group`);
      if (systemMessage) {
        try {
          const io = req.app.get('io');
          io.to(id).emit('new_message', systemMessage);
          io.to(`user_${targetId}`).emit('new_message', systemMessage);
        } catch (_) {}
      }
    }

    try {
      const io = req.app.get('io');
      conv.participants.forEach(uid => {
        const idStr = uid._id ? uid._id.toString() : uid.toString();
        io.to(`user_${idStr}`).emit('group_member_removed', { group: conv, userId: targetId });
      });
      io.to(`user_${targetId}`).emit('group_member_removed', { group: conv, userId: targetId });
    } catch (_) {}

    return res.json(conv);
  } catch (error) {
    console.error('❌ removeMember error:', error);
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to remove member' });
  }
};

export const leaveGroup = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });

    const isMember = conv.participants.map(p => p.toString()).includes(userId.toString());
    if (!isMember) return res.status(403).json({ message: 'Not a member' });

    if (conv.groupAdmin?.toString() === userId.toString()) {
      // Transfer admin to another member if exists
      const other = conv.participants.map(p => p.toString()).find(uid => uid !== userId.toString());
      if (!other) {
        // If alone, delete the group entirely
        await Message.deleteMany({ conversation: conv._id });
        await Conversation.findByIdAndDelete(conv._id);
        return res.json({ deleted: true });
      }
      conv.groupAdmin = other;
    }

    conv.participants = conv.participants.filter(p => p.toString() !== userId.toString());
    await conv.save();

    await populateConversation(conv);

    try {
      const io = req.app.get('io');
      conv.participants.forEach(uid => {
        const idStr = uid._id ? uid._id.toString() : uid.toString();
        io.to(`user_${idStr}`).emit('group_member_left', { group: conv, userId });
      });
    } catch (_) {}

    return res.json(conv);
  } catch (error) {
    console.error('❌ leaveGroup error:', error);
    return res.status(500).json({ message: 'Failed to leave group' });
  }
};

export const transferAdmin = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { newAdminId } = req.body;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });
    // Only the owner can transfer ownership
    if (conv.groupAdmin?.toString() !== userId.toString()) {
      const err = new Error('Only group owner can transfer ownership');
      err.status = 403;
      throw err;
    }

    const isMember = conv.participants.map(p => p.toString()).includes(newAdminId?.toString());
    if (!isMember) return res.status(400).json({ message: 'New admin must be a group member' });

    conv.groupAdmin = newAdminId;
    // Ensure new owner is also in co-admins if not already (optional)
    if (!Array.isArray(conv.groupAdmins)) conv.groupAdmins = [];
    if (!conv.groupAdmins.some(a => a?.toString() === newAdminId.toString())) {
      conv.groupAdmins.push(newAdminId);
    }
    // Optionally, keep previous owner as co-admin
    if (!conv.groupAdmins.some(a => a?.toString() === userId.toString())) {
      conv.groupAdmins.push(userId);
    }

    await conv.save();
    await populateConversation(conv);

    try {
      const io = req.app.get('io');
      conv.participants.forEach(uid => {
        const idStr = uid._id ? uid._id.toString() : uid.toString();
        io.to(`user_${idStr}`).emit('group_admin_transferred', { group: conv, newAdminId });
      });
    } catch (_) {}

    return res.json(conv);
  } catch (error) {
    console.error('❌ transferAdmin error:', error);
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to transfer admin' });
  }
};

export const addGroupAdmin = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { targetUserId } = req.body;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });
    ensureAdmin(conv, userId);

    const tid = targetUserId?.toString();
    const isMember = conv.participants.map(p => p.toString()).includes(tid);
    if (!isMember) return res.status(400).json({ message: 'Target must be a group member' });

    if (!Array.isArray(conv.groupAdmins)) conv.groupAdmins = [];
    const already = conv.groupAdmins.some(a => a?.toString() === tid);
    if (!already) conv.groupAdmins.push(tid);

    await conv.save();
    await populateConversation(conv);

    // Create system message
    const actor = await User.findById(userId, 'username');
    const target = await User.findById(tid, 'username');
    if (actor && target) {
      const systemMessage = await createSystemMessage(id, `${actor.username} added ${target.username} as moderator`);
      if (systemMessage) {
        try {
          const io = req.app.get('io');
          io.to(id).emit('new_message', systemMessage);
        } catch (_) {}
      }
    }

    try {
      const io = req.app.get('io');
      conv.participants.forEach(uid => {
        const idStr = uid._id ? uid._id.toString() : uid.toString();
        io.to(`user_${idStr}`).emit('group_admin_added', { group: conv, userId: tid });
      });
    } catch (_) {}

    return res.json(conv);
  } catch (error) {
    console.error('❌ addGroupAdmin error:', error);
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to add group admin' });
  }
};

export const removeGroupAdmin = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id, userId: targetId } = req.params;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });
    // Only owner or self (co-admin) can remove co-admin rights
    if (!(conv.groupAdmin?.toString() === userId.toString() || userId.toString() === targetId.toString())) {
      const err = new Error('Not authorized to remove admin');
      err.status = 403;
      throw err;
    }

    if (!Array.isArray(conv.groupAdmins)) conv.groupAdmins = [];
    const before = conv.groupAdmins.length;
    conv.groupAdmins = conv.groupAdmins.filter(a => a?.toString() !== targetId.toString());
    if (conv.groupAdmins.length === before) return res.status(404).json({ message: 'User is not an admin' });

    await conv.save();
    await populateConversation(conv);

    // Create system message
    const actor = await User.findById(userId, 'username');
    const target = await User.findById(targetId, 'username');
    if (actor && target) {
      const systemMessage = await createSystemMessage(id, `${actor.username} removed ${target.username} as moderator`);
      if (systemMessage) {
        try {
          const io = req.app.get('io');
          io.to(id).emit('new_message', systemMessage);
        } catch (_) {}
      }
    }

    try {
      const io = req.app.get('io');
      conv.participants.forEach(uid => {
        const idStr = uid._id ? uid._id.toString() : uid.toString();
        io.to(`user_${idStr}`).emit('group_admin_removed', { group: conv, userId: targetId });
      });
    } catch (_) {}

    return res.json(conv);
  } catch (error) {
    console.error('❌ removeGroupAdmin error:', error);
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to remove group admin' });
  }
};

// Get archived group chats only
export const getArchivedGroupChats = async (req, res) => {
  try {
    const userId = req.user.id;
    const { limit = 50, skip = 0 } = req.query;

    const filter = {
      participants: userId,
      isGroup: true,   // ONLY group chats
      archived: true   // ONLY archived
    };

    const limitNum = Math.min(parseInt(limit, 10) || 50, 100);
    const skipNum = parseInt(skip, 10) || 0;

    // Optimized query with lean() and limited field selection
    const groups = await Conversation.find(filter)
      .select('_id participants lastMessage updatedAt archived isGroup groupName groupPhoto groupAdmin groupAdmins')
      .populate('participants', 'username profilePic isOnline displayName')
      .populate({
        path: 'lastMessage',
        select: '_id content sender createdAt attachment type isDeleted',
        populate: { path: 'sender', select: 'username displayName' }
      })
      .sort({ updatedAt: -1 })
      .limit(limitNum)
      .skip(skipNum)
      .lean();

    const totalCount = await Conversation.countDocuments(filter);

    // Format groups with chatType
    const formattedGroups = groups.map(conv => ({
      ...conv,
      chatType: 'GROUP_CHAT',
      isGroup: true
    }));

    return res.json({
      groups: formattedGroups,
      hasMore: skipNum + groups.length < totalCount,
      totalCount
    });
  } catch (error) {
    console.error('❌ getArchivedGroupChats error:', error);
    return res.status(500).json({ message: 'Failed to fetch archived group chats' });
  }
};

export const deleteGroup = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const conv = await Conversation.findById(id);
    if (!conv || !conv.isGroup) return res.status(404).json({ message: 'Group not found' });
    ensureAdmin(conv, userId);

    await Message.deleteMany({ conversation: id });
    await Conversation.findByIdAndDelete(id);

    try {
      const io = req.app.get('io');
      conv.participants.forEach(uid => {
        const idStr = uid._id ? uid._id.toString() : uid.toString();
        io.to(`user_${idStr}`).emit('group_deleted', { groupId: id });
      });
    } catch (_) {}

    return res.json({ success: true });
  } catch (error) {
    console.error('❌ deleteGroup error:', error);
    const status = error.status || 500;
    return res.status(status).json({ message: error.message || 'Failed to delete group' });
  }
};

export default {
  createGroup,
  getMyGroups,
  getGroupById,
  updateGroup,
  addMembers,
  removeMember,
  leaveGroup,
  transferAdmin,
  addGroupAdmin,
  removeGroupAdmin,
  deleteGroup,
  getArchivedGroupChats
};
