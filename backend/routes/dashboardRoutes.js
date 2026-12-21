const express = require('express');
const Batch = require('../models/Batch');
const Inspection = require('../models/Inspection');
const TemperatureRecord = require('../models/TemperatureRecord');
const { protect } = require('../middleware/auth');
const {
  refreshAlerts,
  getDashboardStats,
  getRecentActivity,
  getScopedBatchIds,
  computeEconomics,
} = require('../utils/batchService');
const { regionFilter } = require('../utils/regions');

const router = express.Router();
router.use(protect);

// GET /api/dashboard
router.get('/', async (req, res, next) => {
  try {
    const region = req.activeRegion || 'All India';
    const rf = regionFilter(region);
    // Run throttled bulk refresh + load region batches once (reused for stats, trend, activity & queue)
    const [, batches] = await Promise.all([
      refreshAlerts(),
      Batch.find(rf).sort({ createdAt: -1 }).lean(),
    ]);

    const scopedIds = rf.region ? batches.map((b) => b._id) : null;
    const inspScope = scopedIds ? { batch: { $in: scopedIds } } : {};

    const [stats, activity, openInsp] = await Promise.all([
      getDashboardStats(region, batches),
      getRecentActivity(8, region, scopedIds),
      Inspection.find({ ...inspScope, status: { $ne: 'Completed' } }).populate('batch').lean(),
    ]);
    const recentBatches = batches.slice(0, 6);

    const queue = openInsp
      .filter((i) => i.batch)
      .sort((a, b) => b.batch.riskScore - a.batch.riskScore || new Date(a.createdAt) - new Date(b.createdAt))
      .slice(0, 6);

    // 7-day registration trend computed in memory from already-loaded batches
    const days = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const cutoff = today.getTime() - 6 * 864e5;
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 864e5);
      days.push({
        key: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        count: 0,
        scores: [],
      });
    }
    for (const b of batches) {
      const t = new Date(b.collectionTime).getTime();
      if (t < cutoff) continue;
      const k = new Date(t).toISOString().slice(0, 10);
      const bucket = days.find((d) => d.key === k);
      if (bucket) {
        bucket.count++;
        bucket.scores.push(b.riskScore);
      }
    }
    const trend = days.map((d) => ({
      label: d.label,
      batches: d.count,
      avgRisk: d.scores.length ? Math.round((d.scores.reduce((s, x) => s + x, 0) / d.scores.length) * 10) / 10 : 0,
    }));

    res.json({ stats, activity, queue, recentBatches, trend });
  } catch (err) {
    next(err);
  }
});

// GET /api/dashboard/economics
router.get('/economics', async (req, res, next) => {
  try {
    const price = req.query.price ? Number(req.query.price) : null;
    const validPrice = price && price > 0 && price <= 100000 ? price : null;
    const shareRaw = req.query.share !== undefined ? Number(req.query.share) : 50;
    const share = Math.min(1, Math.max(0, (Number.isFinite(shareRaw) ? shareRaw : 50) / 100));
    const data = await computeEconomics(validPrice, share, req.activeRegion);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/dashboard/reports?type=batches|temperatures|inspections|economics&risk=&format=json|csv
router.get('/reports', async (req, res, next) => {
  try {
    const { type = 'batches', risk, format = 'json' } = req.query;
    const batchFilter = { ...regionFilter(req.activeRegion), ...(risk ? { riskCategory: risk } : {}) };
    const batches = await Batch.find(batchFilter).sort({ riskScore: -1 }).lean();
    const batchIds = batches.map((b) => b._id);

    let title = 'Batch Report';
    let columns = [];
    let rows = [];

    if (type === 'temperatures') {
      title = 'Temperature History Report';
      columns = ['Batch ID', 'Recorded At', 'Temp (°C)', 'Source', 'Device', 'Note'];
      const recs = await TemperatureRecord.find({ batch: { $in: batchIds } }).sort({ recordedAt: -1 }).limit(500).lean();
      rows = recs.map((r) => [r.batchCode, new Date(r.recordedAt).toLocaleString('en-IN'), r.temperatureC, r.source, r.deviceId || '', r.note || '']);
    } else if (type === 'inspections') {
      title = 'Inspection Report';
      columns = ['Batch ID', 'Status', 'Inspector', 'Outcome', 'Rejected (kg)', 'Notes'];
      const insps = await Inspection.find({ batch: { $in: batchIds } }).sort({ createdAt: -1 }).lean();
      rows = insps.map((i) => [i.batchCode, i.status, i.inspector || '', i.outcome || '', i.rejectedKg || 0, i.notes || '']);
    } else if (type === 'economics') {
      title = 'Economic Risk Report';
      columns = ['Batch ID', 'Product', 'Qty (kg)', 'Value (INR)', 'Value at Risk (INR)', 'Actual Loss (INR)'];
      const eco = await computeEconomics(null, 0.5, req.activeRegion);
      rows = eco.rows
        .filter((r) => !risk || r.riskCategory === risk)
        .map((r) => [r.batchCode, r.productName, r.quantityKg, Math.round(r.value), Math.round(r.atRisk), Math.round(r.actualLoss)]);
    } else {
      columns = ['Batch ID', 'Product', 'Category', 'Qty (kg)', 'Source', 'Status', 'Risk Score', 'Risk Level', 'Demo'];
      rows = batches.map((b) => [b.batchCode, b.productName, b.category, b.quantityKg, b.sourceLocation, b.status, b.riskScore, b.riskCategory, b.isDemo ? 'Yes' : 'No']);
    }

    if (format === 'csv') {
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [columns.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="freshguard-${type}.csv"`);
      return res.send(csv);
    }

    res.json({ title, columns, rows, generatedAt: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
