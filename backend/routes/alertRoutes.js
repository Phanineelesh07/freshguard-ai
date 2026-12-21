const express = require('express');
const Alert = require('../models/Alert');
const { protect } = require('../middleware/auth');
const { refreshAlerts, getScopedBatchIds, inspectorAlertFilter } = require('../utils/batchService');

const router = express.Router();
router.use(protect);

// GET /api/alerts/count — ultra-fast badge count + latest unread alert for live inspector toast
router.get('/count', async (req, res, next) => {
  try {
    const scopedIds = await getScopedBatchIds(req.activeRegion);
    const scope = {
      ...(scopedIds ? { batch: { $in: scopedIds } } : {}),
      ...inspectorAlertFilter(req.user),
    };
    const [unreadCount, latestAlert] = await Promise.all([
      Alert.countDocuments({ ...scope, isRead: false, resolved: false }),
      Alert.findOne({ ...scope, isRead: false, resolved: false })
        .sort({ createdAt: -1 })
        .select('title message severity alertType batchCode targetInspector createdAt')
        .lean(),
    ]);
    res.json({ unreadCount, latestAlert });
  } catch (err) {
    next(err);
  }
});

// GET /api/alerts
router.get('/', async (req, res, next) => {
  try {
    await refreshAlerts();
    const { filter = 'active', type, view = 'mine' } = req.query;
    const scopedIds = await getScopedBatchIds(req.activeRegion);
    const inspScope = req.user.role === 'inspector' && view !== 'all' ? inspectorAlertFilter(req.user) : {};
    const scope = {
      ...(scopedIds ? { batch: { $in: scopedIds } } : {}),
      ...inspScope,
    };
    const query = { ...scope };
    if (filter === 'active') query.resolved = false;
    else if (filter === 'unread') {
      query.isRead = false;
      query.resolved = false;
    } else if (filter === 'resolved') query.resolved = true;
    if (type) query.alertType = type;

    const [alerts, unreadCount] = await Promise.all([
      Alert.find(query).sort({ createdAt: -1 }).limit(100).lean(),
      Alert.countDocuments({ ...scope, isRead: false, resolved: false }),
    ]);
    res.json({ alerts, unreadCount });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/alerts/read-all
router.patch('/read-all', async (req, res, next) => {
  try {
    const scopedIds = await getScopedBatchIds(req.activeRegion);
    const scope = {
      ...(scopedIds ? { batch: { $in: scopedIds } } : {}),
      ...inspectorAlertFilter(req.user),
    };
    await Alert.updateMany({ ...scope, isRead: false }, { $set: { isRead: true } });
    res.json({ message: 'All alerts marked as read.' });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/alerts/:id
router.patch('/:id', async (req, res, next) => {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) return res.status(404).json({ error: 'Alert not found.' });
    if (req.body.isRead !== undefined) alert.isRead = Boolean(req.body.isRead);
    if (req.body.resolved !== undefined) {
      alert.resolved = Boolean(req.body.resolved);
      if (alert.resolved) alert.isRead = true;
    }
    await alert.save();
    res.json({ alert });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
