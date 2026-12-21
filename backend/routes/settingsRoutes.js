const crypto = require('crypto');
const express = require('express');
const { protect, allowRoles } = require('../middleware/auth');
const { getAllSettings, setSetting } = require('../utils/batchService');
const { clearDemoData, loadDemoData, ensureRegionalDemoData } = require('../seed');

const router = express.Router();
router.use(protect);

// GET /api/settings
router.get('/', async (req, res, next) => {
  try {
    const settings = await getAllSettings();
    res.json({
      settings,
      llmEnabled: Boolean(process.env.ANTHROPIC_API_KEY),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/settings (admin only)
router.put('/', allowRoles('admin'), async (req, res, next) => {
  try {
    const allowed = [
      'organization_name',
      'default_price_per_kg',
      'inspection_delay_hours',
      'monitoring_gap_hours',
      'simulation_mode',
      'iot_device_key',
    ];
    for (const key of allowed) {
      if (req.body?.[key] !== undefined) {
        await setSetting(key, req.body[key]);
      }
    }
    const settings = await getAllSettings();
    res.json({ settings, message: 'Settings saved.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/settings/generate-iot-key
router.post('/generate-iot-key', allowRoles('admin'), async (req, res, next) => {
  try {
    const key = `fg_${crypto.randomBytes(16).toString('hex')}`;
    await setSetting('iot_device_key', key);
    res.json({ key });
  } catch (err) {
    next(err);
  }
});

// POST /api/settings/demo/load
router.post('/demo/load', allowRoles('admin'), async (req, res, next) => {
  try {
    await clearDemoData();
    const count = await loadDemoData();
    await ensureRegionalDemoData();
    res.json({ message: `Loaded demo batches across all Indian regions.`, count });
  } catch (err) {
    next(err);
  }
});

// POST /api/settings/demo/clear
router.post('/demo/clear', allowRoles('admin'), async (req, res, next) => {
  try {
    const count = await clearDemoData();
    res.json({ message: `Removed ${count} demo batches.`, count });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
