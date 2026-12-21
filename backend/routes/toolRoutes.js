const express = require('express');
const Batch = require('../models/Batch');
const TemperatureRecord = require('../models/TemperatureRecord');
const { protect } = require('../middleware/auth');
const {
  assessRisk,
  inputsFromBatch,
  STORAGE_TYPES,
  TRANSPORT_CONDITIONS,
  HANDLING_CONDITIONS,
} = require('../utils/riskEngine');
const { askAssistant } = require('../utils/assistant');

const router = express.Router();
router.use(protect);

// POST /api/tools/simulate — hypothetical What-If simulator (never writes to DB)
router.post('/simulate', async (req, res, next) => {
  try {
    const d = req.body || {};
    const batch = await Batch.findOne({ batchCode: String(d.batchCode || '').toUpperCase() }).lean();
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });

    const hours = Number(d.hours);
    const temp = Number(d.temperature);
    const delay = Number(d.delay ?? 0);
    if (!Number.isFinite(hours) || !Number.isFinite(temp) || !Number.isFinite(delay)) {
      return res.status(400).json({ error: 'Hours, temperature, and delay must be valid numbers.' });
    }

    const records = await TemperatureRecord.find({ batch: batch._id }).sort({ recordedAt: 1 }).lean();
    const originalInputs = inputsFromBatch(batch, records);
    const original = assessRisk(originalInputs);

    const hypothetical = assessRisk({
      ...originalInputs,
      hoursSinceCollection: Math.max(0, Math.min(2000, hours)),
      currentTemperature: Math.max(-40, Math.min(60, temp)),
      temperatures: [Math.max(-40, Math.min(60, temp))],
      readingIntervalHours: [Math.min(Math.max(hours, 1), 12)],
      hoursSinceLastReading: 0,
      handlingCondition: d.handling in HANDLING_CONDITIONS ? d.handling : batch.handlingCondition,
      storageType: d.storageType in STORAGE_TYPES ? d.storageType : batch.storageType,
      transportCondition: d.transport in TRANSPORT_CONDITIONS ? d.transport : batch.transportCondition,
      transportDelayHours: Math.max(0, Math.min(240, delay)),
    });

    const origMap = Object.fromEntries(original.factors.map((f) => [f.key, f.points]));
    const diffs = hypothetical.factors.map((f) => ({
      label: f.label,
      original: origMap[f.key] ?? 0,
      hypothetical: f.points,
      change: Math.round((f.points - (origMap[f.key] ?? 0)) * 10) / 10,
    }));

    res.json({
      note: 'Hypothetical scenario — original batch records are untouched.',
      original,
      hypothetical,
      diffs,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/tools/assistant — bilingual EN/TE assistant
router.post('/assistant', async (req, res, next) => {
  try {
    const question = String(req.body?.question || '').trim();
    const lang = req.body?.language || req.user.language || 'en';
    if (!question) return res.status(400).json({ error: 'Enter a question first.' });
    const answer = await askAssistant(question, lang, req.activeRegion);
    res.json(answer);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
