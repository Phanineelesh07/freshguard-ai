const express = require('express');
const Batch = require('../models/Batch');
const Inspection = require('../models/Inspection');
const Alert = require('../models/Alert');
const User = require('../models/User');
const { protect, allowRoles } = require('../middleware/auth');
const {
  addUpdateAlert,
  defaultDelayHoursFor,
  getFloatSetting,
  getScopedBatchIds,
  inspectorAlertFilter,
  refreshAlerts,
} = require('../utils/batchService');

const router = express.Router();
router.use(protect);

const STATUSES = ['Pending', 'In Progress', 'Completed'];
const OUTCOMES = ['Accepted', 'Accepted with conditions', 'Needs lab testing', 'Rejected'];

function escapeRx(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assignedToUserFilter(user) {
  const or = [{ inspectorId: user._id }];
  if (user.fullName && user.fullName.trim()) {
    or.push({ inspector: new RegExp(`^${escapeRx(user.fullName.trim())}$`, 'i') });
  }
  if (user.username && user.username.trim()) {
    or.push({ inspector: new RegExp(`^${escapeRx(user.username.trim())}$`, 'i') });
  }
  return { $or: or };
}

// GET /api/inspections/inspectors — real Inspector accounts (optionally prioritized by batch region)
router.get('/inspectors', async (req, res, next) => {
  try {
    const targetRegion = (req.query.region || '').trim().toLowerCase();
    const list = await User.find({ role: 'inspector' })
      .sort({ region: 1, fullName: 1 })
      .select('_id username fullName email region')
      .lean();
    const mapped = list.map((u) => ({
      ...u,
      region: u.region || 'Andhra Pradesh',
      matchesRegion: targetRegion ? (u.region || '').toLowerCase() === targetRegion : true,
    }));
    mapped.sort((a, b) => Number(b.matchesRegion) - Number(a.matchesRegion));
    res.json(mapped);
  } catch (err) {
    next(err);
  }
});

// GET /api/inspections
router.get('/', async (req, res, next) => {
  try {
    await refreshAlerts();
    const { status = req.user.role === 'inspector' ? 'mine' : 'open', risk, q = '' } = req.query;
    const scopedIds = await getScopedBatchIds(req.activeRegion);
    const baseScope = scopedIds ? { batch: { $in: scopedIds } } : {};
    const mineScope = assignedToUserFilter(req.user);

    let filter = { ...baseScope };
    if (status === 'mine') {
      filter = { $and: [baseScope, mineScope, { status: { $ne: 'Completed' } }] };
    } else if (status === 'open') {
      filter.status = { $ne: 'Completed' };
    } else if (STATUSES.includes(status)) {
      filter.status = status;
    }

    const list = await Inspection.find(filter).populate('batch').lean();
    let rows = list.filter((i) => i.batch);
    if (risk) rows = rows.filter((i) => i.batch.riskCategory === risk);
    if (q && q.trim()) {
      const needle = q.trim().toLowerCase();
      rows = rows.filter(
        (i) =>
          (i.batchCode || '').toLowerCase().includes(needle) ||
          (i.batch.productName || '').toLowerCase().includes(needle) ||
          (i.inspector || '').toLowerCase().includes(needle) ||
          (i.batch.sourceLocation || '').toLowerCase().includes(needle)
      );
    }

    const now = Date.now();
    rows = rows.map((r) => ({
      ...r,
      isOverdue: r.status !== 'Completed' && Boolean(r.dueAt) && new Date(r.dueAt).getTime() < now,
    }));

    // Prioritize overdue first, then highest risk score, then earliest due date
    rows.sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (b.batch.riskScore !== a.batch.riskScore) return b.batch.riskScore - a.batch.riskScore;
      const ad = a.dueAt ? new Date(a.dueAt).getTime() : Infinity;
      const bd = b.dueAt ? new Date(b.dueAt).getTime() : Infinity;
      return ad - bd;
    });

    const [pending, inProgress, completed, overdue, mineCount, assistantAlerts] = await Promise.all([
      Inspection.countDocuments({ ...baseScope, status: 'Pending' }),
      Inspection.countDocuments({ ...baseScope, status: 'In Progress' }),
      Inspection.countDocuments({ ...baseScope, status: 'Completed' }),
      Inspection.countDocuments({
        ...baseScope,
        status: { $ne: 'Completed' },
        dueAt: { $lt: new Date(now) },
      }),
      Inspection.countDocuments({ $and: [baseScope, mineScope, { status: { $ne: 'Completed' } }] }),
      Alert.find({
        ...baseScope,
        ...inspectorAlertFilter(req.user),
        resolved: false,
        alertType: { $in: ['risk_change', 'delayed_inspection', 'temperature', 'high_risk'] },
      })
        .sort({ createdAt: -1 })
        .limit(4)
        .lean(),
    ]);

    res.json({
      counts: { Pending: pending, 'In Progress': inProgress, Completed: completed, Overdue: overdue, Mine: mineCount },
      rows,
      assistantAlerts,
      outcomes: OUTCOMES,
      statuses: STATUSES,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/inspections/:batchCode
router.post('/:batchCode', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.batchCode.toUpperCase() });
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });
    const existing = await Inspection.findOne({ batch: batch._id, status: { $ne: 'Completed' } });
    if (existing) return res.status(409).json({ error: 'This batch already has an open inspection.' });

    const highLimit = await getFloatSetting('inspection_delay_hours');
    const customHrs = req.user.role === 'admin' && req.body?.targetDelayHours !== undefined
      ? Number(req.body.targetDelayHours)
      : NaN;
    const targetDelayHours = Number.isFinite(customHrs) && customHrs >= 0.25 && customHrs <= 168
      ? customHrs
      : defaultDelayHoursFor(batch.riskCategory, highLimit);
    const dueAt = new Date(Date.now() + targetDelayHours * 36e5);

    const insp = await Inspection.create({
      batch: batch._id,
      batchCode: batch.batchCode,
      status: 'Pending',
      inspector: String(req.body?.inspector || '').trim(),
      targetDelayHours,
      dueAt,
      assignedByAdmin: Number.isFinite(customHrs),
    });

    await addUpdateAlert(
      batch,
      `Inspection assigned — ${batch.batchCode}`,
      `Inspect within ${targetDelayHours} h (by ${dueAt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })})${insp.inspector ? ` · Inspector: ${insp.inspector}` : ''}.`,
      `assigned-${insp._id}`,
      insp.inspector
    );

    if (insp.inspector) {
      await Alert.updateMany(
        { batch: batch._id, resolved: false },
        { $set: { targetInspector: insp.inspector } }
      );
    }

    res.status(201).json({ inspection: insp });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/inspections/:id/deadline — Admin assigns or updates delay time & inspector
router.patch('/:id/deadline', allowRoles('admin'), async (req, res, next) => {
  try {
    const insp = await Inspection.findById(req.params.id).populate('batch');
    if (!insp || !insp.batch) return res.status(404).json({ error: 'Inspection not found.' });
    if (insp.status === 'Completed') {
      return res.status(400).json({ error: 'Cannot change deadline on a completed inspection.' });
    }

    const hrs = Number(req.body?.targetDelayHours);
    if (!Number.isFinite(hrs) || hrs < 0.25 || hrs > 168) {
      return res.status(400).json({ error: 'Delay time must be between 0.25 and 168 hours.' });
    }

    const dueAt = new Date(Date.now() + hrs * 36e5);
    insp.targetDelayHours = Math.round(hrs * 100) / 100;
    insp.dueAt = dueAt;
    insp.assignedByAdmin = true;
    if (req.body?.inspectorId !== undefined) {
      if (!req.body.inspectorId) {
        insp.inspectorId = null;
        insp.inspector = '';
      } else {
        const chosen = await User.findById(req.body.inspectorId).select('_id fullName role').lean();
        if (!chosen) return res.status(400).json({ error: 'Selected inspector account not found.' });
        insp.inspectorId = chosen._id;
        insp.inspector = chosen.fullName;
      }
    } else if (req.body?.inspector !== undefined) {
      const name = String(req.body.inspector).trim();
      insp.inspector = name;
      if (name) {
        const matched = await User.findOne({ role: 'inspector', fullName: new RegExp(`^${escapeRx(name)}$`, 'i') })
          .select('_id')
          .lean();
        insp.inspectorId = matched?._id || null;
      } else {
        insp.inspectorId = null;
      }
    }
    await insp.save();

    // Clear previous overdue alert for this inspection so the new SLA countdown takes over
    await Alert.updateMany(
      { batch: insp.batch._id, alertType: 'delayed_inspection', resolved: false },
      { $set: { resolved: true } }
    );

    // Re-route any open alerts for this batch directly to the assigned inspector
    if (insp.inspector) {
      await Alert.updateMany(
        { batch: insp.batch._id, resolved: false },
        { $set: { targetInspector: insp.inspector } }
      );
    }

    const who = insp.inspector ? ` · Sent directly to ${insp.inspector}` : '';
    const dueLabel = dueAt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    await addUpdateAlert(
      insp.batch,
      `Inspection deadline set — ${insp.batchCode}`,
      `Admin assigned ${insp.targetDelayHours} h window. Inspect by ${dueLabel}${who}.`,
      `deadline-${insp._id}-${Date.now()}`,
      insp.inspector
    );

    res.json({ inspection: insp });
  } catch (err) {
    next(err);
  }
});

// PUT /api/inspections/:id
router.put('/:id', async (req, res, next) => {
  try {
    const insp = await Inspection.findById(req.params.id).populate('batch');
    if (!insp || !insp.batch) return res.status(404).json({ error: 'Inspection not found.' });

    const { status, inspector, outcome, rejectedKg, notes } = req.body || {};
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status.' });

    if (status === 'In Progress' && !inspector && !insp.inspector) {
      return res.status(400).json({ error: 'Assign an inspector before starting.' });
    }
    if (status === 'Completed' && !OUTCOMES.includes(outcome)) {
      return res.status(400).json({ error: 'Select an inspection outcome to complete it.' });
    }

    const rej = rejectedKg !== undefined && rejectedKg !== '' ? Number(rejectedKg) : 0;
    if (Number.isNaN(rej) || rej < 0 || rej > insp.batch.quantityKg) {
      return res.status(400).json({ error: `Rejected quantity must be between 0 and ${insp.batch.quantityKg} kg.` });
    }

    insp.status = status;
    const prevInspector = insp.inspector;
    if (inspector !== undefined) insp.inspector = String(inspector).trim();
    if (insp.inspector && insp.inspector !== prevInspector) {
      await Alert.updateMany(
        { batch: insp.batch._id, resolved: false },
        { $set: { targetInspector: insp.inspector } }
      );
    }
    if (notes !== undefined) insp.notes = String(notes).slice(0, 1000);

    if (status === 'Completed') {
      insp.outcome = outcome;
      insp.rejectedKg = rej;
      insp.completedAt = new Date();
      if (outcome === 'Rejected') {
        insp.batch.status = 'Rejected';
        await insp.batch.save();
      }
      await addUpdateAlert(
        insp.batch,
        `Inspection completed — ${insp.batchCode}`,
        `Outcome: ${outcome}. Rejected: ${rej} kg.`,
        `insp-${insp._id}`
      );
      await Alert.updateMany({ batch: insp.batch._id, alertType: 'delayed_inspection' }, { $set: { resolved: true } });
    } else {
      insp.completedAt = null;
    }

    await insp.save();
    res.json({ inspection: insp });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
