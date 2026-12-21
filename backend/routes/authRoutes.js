const express = require('express');
const User = require('../models/User');
const Batch = require('../models/Batch');
const Inspection = require('../models/Inspection');
const Alert = require('../models/Alert');
const { signToken, protect, allowRoles } = require('../middleware/auth');
const { REGIONS, BATCH_REGIONS, normalizeRegion } = require('../utils/regions');

const router = express.Router();

// GET /api/auth/regions — public list of Indian regions + live batch counts
router.get('/regions', async (req, res, next) => {
  try {
    const counts = await Batch.aggregate([
      { $group: { _id: { $ifNull: ['$region', 'Andhra Pradesh'] }, count: { $sum: 1 } } },
    ]);
    const map = {};
    let total = 0;
    for (const c of counts) {
      map[c._id] = c.count;
      total += c.count;
    }
    res.json(
      REGIONS.map((r) => ({
        ...r,
        batchCount: r.name === 'All India' ? total : map[r.name] || 0,
      }))
    );
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const { username, fullName, email, organization, password, region } = req.body || {};
    if (!username || !fullName || !password) {
      return res.status(400).json({ error: 'Username, full name, and password are required.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    const cleanRegion = normalizeRegion(region);
    if (!cleanRegion || !BATCH_REGIONS.includes(cleanRegion)) {
      return res.status(400).json({ error: 'Please select a valid Indian region.' });
    }
    const cleanUsername = String(username).trim().toLowerCase();
    const exists = await User.exists({ username: cleanUsername });
    if (exists) {
      return res.status(409).json({ error: 'Username is already taken.' });
    }
    const user = new User({
      username: cleanUsername,
      fullName: String(fullName).trim(),
      email: (email || '').trim().toLowerCase(),
      organization: (organization || '').trim(),
      role: 'inspector',
      region: cleanRegion,
    });
    await user.setPassword(password);
    await user.save();
    res.status(201).json({
      token: signToken(user, cleanRegion),
      user: { ...user.toSafeJSON(), activeRegion: cleanRegion },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { username, password, region } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Enter your username and password.' });
    }
    const user = await User.findOne({ username: String(username).trim().toLowerCase() });
    if (!user || !(await user.checkPassword(password))) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }
    const selectedRegion = normalizeRegion(region);
    const activeRegion = user.role === 'admin' ? (selectedRegion || user.region || 'All India') : (user.region || 'All India');
    res.json({
      token: signToken(user, activeRegion),
      user: { ...user.toSafeJSON(), activeRegion },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/switch-region (admin only)
router.post('/switch-region', protect, allowRoles('admin'), async (req, res) => {
  const activeRegion = normalizeRegion(req.body?.region);
  if (!activeRegion) {
    return res.status(400).json({ error: 'Invalid Indian region selected.' });
  }
  res.json({
    token: signToken(req.user, activeRegion),
    user: { ...req.user.toSafeJSON(), activeRegion },
  });
});

// GET /api/auth/me
router.get('/me', protect, (req, res) => {
  res.json({ user: { ...req.user.toSafeJSON(), activeRegion: req.activeRegion } });
});

// PUT /api/auth/profile
router.put('/profile', protect, async (req, res, next) => {
  try {
    const { fullName, email, organization, language } = req.body || {};
    if (fullName) req.user.fullName = String(fullName).trim();
    if (email !== undefined) req.user.email = String(email).trim().toLowerCase();
    if (organization !== undefined) req.user.organization = String(organization).trim();
    if (language === 'en' || language === 'te') req.user.language = language;
    await req.user.save();
    res.json({ user: req.user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

// PUT /api/auth/password
router.put('/password', protect, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new passwords are required.' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    if (!(await req.user.checkPassword(currentPassword))) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    await req.user.setPassword(newPassword);
    await req.user.save();
    res.json({ message: 'Password updated.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/users (admin panel)
router.get('/users', protect, allowRoles('admin'), async (req, res, next) => {
  try {
    const [users, assignedAgg] = await Promise.all([
      User.find().sort({ role: 1, fullName: 1 }),
      Inspection.aggregate([
        { $match: { status: { $ne: 'Completed' }, inspectorId: { $ne: null } } },
        { $group: { _id: '$inspectorId', count: { $sum: 1 } } },
      ]),
    ]);
    const assignedMap = Object.fromEntries(assignedAgg.map((a) => [String(a._id), a.count]));
    res.json(
      users.map((u) => ({
        ...u.toSafeJSON(),
        assignedOpen: assignedMap[String(u._id)] || 0,
      }))
    );
  } catch (err) {
    next(err);
  }
});

// PATCH /api/auth/users/:id/role (admin panel)
router.patch('/users/:id/role', protect, allowRoles('admin'), async (req, res, next) => {
  try {
    const { role } = req.body || {};
    if (!['admin', 'inspector'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    user.role = role;
    await user.save();
    res.json({ user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/auth/users/:id/password (admin resets an inspector's/user's password)
router.patch('/users/:id/password', protect, allowRoles('admin'), async (req, res, next) => {
  try {
    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    await user.setPassword(String(newPassword));
    await user.save();
    res.json({ message: `Password reset for ${user.fullName} (@${user.username}).` });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/auth/users/:id (admin deletes an inspector/user and unassigns open inspections)
router.delete('/users/:id', protect, allowRoles('admin'), async (req, res, next) => {
  try {
    if (String(req.params.id) === String(req.user._id)) {
      return res.status(400).json({ error: 'You cannot delete your own logged-in admin account.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    await Promise.all([
      Inspection.updateMany(
        { $or: [{ inspectorId: user._id }, { inspector: user.fullName }], status: { $ne: 'Completed' } },
        { $set: { inspectorId: null, inspector: '' } }
      ),
      Alert.updateMany(
        { targetInspector: user.fullName, resolved: false },
        { $set: { targetInspector: '' } }
      ),
    ]);
    await User.deleteOne({ _id: user._id });

    res.json({ message: `Deleted ${user.fullName} (@${user.username}) and unassigned any open inspections.` });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
