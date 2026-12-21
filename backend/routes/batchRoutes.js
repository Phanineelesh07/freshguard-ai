const express = require('express');
const Batch = require('../models/Batch');
const TemperatureRecord = require('../models/TemperatureRecord');
const RiskAssessment = require('../models/RiskAssessment');
const Inspection = require('../models/Inspection');
const SupplyChainEvent = require('../models/SupplyChainEvent');
const { protect } = require('../middleware/auth');
const {
  CATEGORY_PROFILES,
  CATEGORIES,
  STORAGE_TYPES,
  TRANSPORT_CONDITIONS,
  HANDLING_CONDITIONS,
  thresholdFor,
} = require('../utils/riskEngine');
const {
  generateBatchCode,
  reassessBatch,
  ensurePendingInspection,
  addUpdateAlert,
  refreshAlerts,
  getSetting,
  deleteBatchCascade,
} = require('../utils/batchService');
const { BATCH_REGIONS, normalizeRegion, regionFilter } = require('../utils/regions');

const router = express.Router();
router.use(protect);

const STATUSES = ['In Storage', 'In Transit', 'Delivered', 'Sold', 'Rejected'];
const STAGES = ['Fisherman / Farm', 'Collection Centre', 'Cold Storage', 'Distributor', 'Retailer'];

// GET /api/batches/meta — dropdown options + rule weights for live preview
router.get('/meta', (req, res) => {
  res.json({
    categories: CATEGORIES,
    profiles: CATEGORY_PROFILES,
    storageTypes: Object.keys(STORAGE_TYPES),
    transportConditions: Object.keys(TRANSPORT_CONDITIONS),
    handlingConditions: Object.keys(HANDLING_CONDITIONS),
    weights: { storage: STORAGE_TYPES, transport: TRANSPORT_CONDITIONS, handling: HANDLING_CONDITIONS },
    statuses: STATUSES,
    stages: STAGES,
    regions: BATCH_REGIONS,
  });
});

// GET /api/batches — search, filter, sort
router.get('/', async (req, res, next) => {
  try {
    const { q, category, status, risk, sort = 'risk' } = req.query;
    const filter = { ...regionFilter(req.activeRegion) };
    if (q && q.trim()) {
      const rx = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ batchCode: rx }, { productName: rx }, { sourceLocation: rx }, { supplierName: rx }];
    }
    if (category) filter.category = category;
    if (status) filter.status = status;
    if (risk) filter.riskCategory = risk;

    const sortMap = {
      risk: { riskScore: -1, createdAt: -1 },
      newest: { createdAt: -1 },
      oldest: { collectionTime: 1 },
      quantity: { quantityKg: -1 },
    };
    const batches = await Batch.find(filter).sort(sortMap[sort] || sortMap.risk).lean();
    res.json(
      batches.map((b) => ({
        ...b,
        thresholdC: thresholdFor(b.category),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// POST /api/batches — create batch + initial temp reading + first journey stage + score + alert
router.post('/', async (req, res, next) => {
  try {
    const d = req.body || {};
    const productName = String(d.productName || '').trim();
    const supplierName = String(d.supplierName || '').trim();
    const sourceLocation = String(d.sourceLocation || '').trim();
    const quantityKg = Number(d.quantityKg);

    if (!productName || !supplierName || !sourceLocation || !Number.isFinite(quantityKg) || quantityKg <= 0) {
      return res.status(400).json({ error: 'Product name, supplier, source location, and positive quantity are required.' });
    }
    if (!CATEGORIES.includes(d.category)) return res.status(400).json({ error: 'Invalid product category.' });
    if (!(d.storageType in STORAGE_TYPES)) return res.status(400).json({ error: 'Invalid storage type.' });
    if (!(d.transportCondition in TRANSPORT_CONDITIONS)) return res.status(400).json({ error: 'Invalid transport condition.' });
    if (!(d.handlingCondition in HANDLING_CONDITIONS)) return res.status(400).json({ error: 'Invalid handling condition.' });

    const collectionTime = d.collectionTime ? new Date(d.collectionTime) : new Date(Date.now() - 2 * 36e5);
    const storageStartTime = d.storageStartTime ? new Date(d.storageStartTime) : collectionTime;
    if (storageStartTime < collectionTime) {
      return res.status(400).json({ error: 'Storage start time cannot be before collection time.' });
    }

    const tempVal = d.currentTemperature !== '' && d.currentTemperature !== null && d.currentTemperature !== undefined
      ? Number(d.currentTemperature)
      : null;
    if (tempVal !== null && (Number.isNaN(tempVal) || tempVal < -40 || tempVal > 60)) {
      return res.status(400).json({ error: 'Temperature must be between -40°C and 60°C.' });
    }

    const batchRegion = normalizeRegion(d.region);
    const resolvedRegion =
      batchRegion && batchRegion !== 'All India'
        ? batchRegion
        : req.activeRegion && req.activeRegion !== 'All India'
        ? req.activeRegion
        : 'Andhra Pradesh';

    const batchCode = await generateBatchCode();
    const batch = await Batch.create({
      batchCode,
      productName,
      category: d.category,
      quantityKg,
      supplierName,
      sourceLocation,
      region: resolvedRegion,
      collectionTime,
      storageStartTime,
      currentTemperature: tempVal,
      storageType: d.storageType,
      transportCondition: d.transportCondition,
      transportDelayHours: Math.max(0, Number(d.transportDelayHours) || 0),
      handlingCondition: d.handlingCondition,
      expectedDelivery: d.expectedDelivery ? new Date(d.expectedDelivery) : null,
      pricePerKg: d.pricePerKg !== '' && d.pricePerKg !== null && d.pricePerKg !== undefined ? Math.max(0, Number(d.pricePerKg)) : null,
      notes: String(d.notes || '').slice(0, 1000),
      status: 'In Storage',
      createdBy: req.user._id,
    });

    if (tempVal !== null) {
      await TemperatureRecord.create({
        batch: batch._id,
        batchCode: batch.batchCode,
        temperatureC: tempVal,
        recordedAt: new Date(),
        source: 'manual',
        note: 'Entered at registration',
      });
    }

    await SupplyChainEvent.create({
      batch: batch._id,
      batchCode: batch.batchCode,
      stage: 'Fisherman / Farm',
      location: sourceLocation,
      responsible: supplierName,
      occurredAt: collectionTime,
      notes: 'Collection',
    });

    const { result } = await reassessBatch(batch);
    await ensurePendingInspection(batch);
    await addUpdateAlert(
      batch,
      `Batch registered — ${batch.batchCode}`,
      `${batch.productName} (${batch.quantityKg} kg) scored ${result.score}/100 (${result.category}).`,
      'registered'
    );
    await refreshAlerts(true);

    res.status(201).json({ batch, assessment: result });
  } catch (err) {
    next(err);
  }
});

// GET /api/batches/:code — unified connected payload for the Batch Workspace
router.get('/:code', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.code.toUpperCase() }).lean();
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });

    const [temperatures, latestAssessment, inspections, events] = await Promise.all([
      TemperatureRecord.find({ batch: batch._id }).sort({ recordedAt: 1 }).lean(),
      RiskAssessment.findOne({ batch: batch._id }).sort({ createdAt: -1 }).lean(),
      Inspection.find({ batch: batch._id }).sort({ createdAt: -1 }).lean(),
      SupplyChainEvent.find({ batch: batch._id }).sort({ occurredAt: 1 }).lean(),
    ]);

    const profile = CATEGORY_PROFILES[batch.category] || CATEGORY_PROFILES.Finfish;
    res.json({
      batch: { ...batch, thresholdC: profile.tempMaxC, minTempC: profile.tempMinC },
      assessment: latestAssessment,
      temperatures,
      inspections,
      events,
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/batches/:code — update real batch conditions and recalculate risk
router.put('/:code', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.code.toUpperCase() });
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });
    const d = req.body || {};

    if (d.status && STATUSES.includes(d.status)) batch.status = d.status;
    if (d.storageType && d.storageType in STORAGE_TYPES) batch.storageType = d.storageType;
    if (d.transportCondition && d.transportCondition in TRANSPORT_CONDITIONS) batch.transportCondition = d.transportCondition;
    if (d.handlingCondition && d.handlingCondition in HANDLING_CONDITIONS) batch.handlingCondition = d.handlingCondition;
    if (d.transportDelayHours !== undefined) batch.transportDelayHours = Math.max(0, Number(d.transportDelayHours) || 0);
    if (d.pricePerKg !== undefined) {
      batch.pricePerKg = d.pricePerKg === '' || d.pricePerKg === null ? null : Math.max(0, Number(d.pricePerKg));
    }
    if (d.notes !== undefined) batch.notes = String(d.notes).slice(0, 1000);

    const { result } = await reassessBatch(batch);
    await ensurePendingInspection(batch);
    await addUpdateAlert(
      batch,
      `Batch updated — ${batch.batchCode}`,
      `Conditions updated; preliminary risk is now ${result.score}/100 (${result.category}).`
    );
    await refreshAlerts(true);
    res.json({ batch, assessment: result });
  } catch (err) {
    next(err);
  }
});

// POST /api/batches/:code/reassess
router.post('/:code/reassess', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.code.toUpperCase() });
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });
    const { result } = await reassessBatch(batch);
    await ensurePendingInspection(batch);
    await refreshAlerts(true);
    res.json({ batch, assessment: result });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/batches/:code
router.delete('/:code', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.code.toUpperCase() });
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });
    await deleteBatchCascade(batch._id);
    res.json({ message: `Batch ${batch.batchCode} deleted.` });
  } catch (err) {
    next(err);
  }
});

// POST /api/batches/:code/readings — add manual temperature reading
router.post('/:code/readings', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.code.toUpperCase() });
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });
    const temp = Number(req.body?.temperatureC);
    if (!Number.isFinite(temp) || temp < -40 || temp > 60) {
      return res.status(400).json({ error: 'Temperature must be between -40°C and 60°C.' });
    }
    const recordedAt = req.body?.recordedAt ? new Date(req.body.recordedAt) : new Date();
    const record = await TemperatureRecord.create({
      batch: batch._id,
      batchCode: batch.batchCode,
      temperatureC: Math.round(temp * 10) / 10,
      recordedAt,
      source: 'manual',
      note: String(req.body?.note || '').slice(0, 255),
    });
    const { result } = await reassessBatch(batch);
    await ensurePendingInspection(batch);
    await refreshAlerts(true);
    res.status(201).json({ record, batch, assessment: result });
  } catch (err) {
    next(err);
  }
});

// POST /api/batches/:code/simulate-readings — clearly labelled simulated sensor readings
router.post('/:code/simulate-readings', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.code.toUpperCase() });
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });
    if ((await getSetting('simulation_mode')) !== 'on') {
      return res.status(403).json({ error: 'Simulation mode is turned off in Settings.' });
    }
    const scenario = req.body?.scenario === 'excursion' ? 'excursion' : 'normal';
    const profile = CATEGORY_PROFILES[batch.category] || CATEGORY_PROFILES.Finfish;
    const base = (profile.tempMinC + profile.tempMaxC) / 2;
    const last = await TemperatureRecord.findOne({ batch: batch._id }).sort({ recordedAt: -1 }).lean();
    const now = Date.now();
    const start = last ? Math.max(new Date(last.recordedAt).getTime() + 30 * 60e3, now - 6 * 36e5) : now - 6 * 36e5;
    const n = 6;
    const step = Math.max(10 * 60e3, (now - start) / n);
    const docs = [];
    for (let i = 0; i < n; i++) {
      let temp = base + (Math.random() - 0.5) * 1.4;
      if (scenario === 'excursion' && i >= 3) {
        temp = profile.tempMaxC + 2 + Math.random() * 4;
      }
      docs.push({
        batch: batch._id,
        batchCode: batch.batchCode,
        temperatureC: Math.round(temp * 10) / 10,
        recordedAt: new Date(Math.min(now, start + step * (i + 1))),
        source: 'simulated',
        deviceId: 'SIM-01',
        note: `Simulated (${scenario})`,
      });
    }
    await TemperatureRecord.insertMany(docs);
    const { result } = await reassessBatch(batch);
    await ensurePendingInspection(batch);
    await refreshAlerts(true);
    res.status(201).json({ added: docs.length, batch, assessment: result });
  } catch (err) {
    next(err);
  }
});

// POST /api/batches/:code/stages — add supply-chain journey event
router.post('/:code/stages', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.code.toUpperCase() });
    if (!batch) return res.status(404).json({ error: 'Batch not found.' });
    const { stage, location, responsible, notes, occurredAt } = req.body || {};
    if (!STAGES.includes(stage) || !location || !String(location).trim()) {
      return res.status(400).json({ error: 'Valid stage and location are required.' });
    }
    const when = occurredAt ? new Date(occurredAt) : new Date();
    if (when < new Date(batch.collectionTime)) {
      return res.status(400).json({ error: 'Stage time cannot be before collection time.' });
    }
    const event = await SupplyChainEvent.create({
      batch: batch._id,
      batchCode: batch.batchCode,
      stage,
      location: String(location).trim(),
      responsible: String(responsible || '').trim(),
      notes: String(notes || '').slice(0, 255),
      occurredAt: when,
    });
    if (stage === 'Distributor' && batch.status === 'In Storage') batch.status = 'In Transit';
    if (stage === 'Retailer') batch.status = 'Delivered';
    await batch.save();
    await addUpdateAlert(batch, `Journey updated — ${batch.batchCode}`, `Reached ${stage} at ${location}.`);
    res.status(201).json({ event, batch });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
