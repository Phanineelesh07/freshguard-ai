const express = require('express');
const Batch = require('../models/Batch');
const TemperatureRecord = require('../models/TemperatureRecord');
const RiskAssessment = require('../models/RiskAssessment');
const Inspection = require('../models/Inspection');
const SupplyChainEvent = require('../models/SupplyChainEvent');
const { CATEGORY_PROFILES } = require('../utils/riskEngine');

const router = express.Router();

// GET /api/public/passport/:code — public QR passport (no auth, hides supplier/price/notes)
router.get('/passport/:code', async (req, res, next) => {
  try {
    const batch = await Batch.findOne({ batchCode: req.params.code.toUpperCase() }).lean();
    if (!batch) return res.status(404).json({ error: 'Passport not found.' });

    const [temperatures, latestAssessment, inspections, events] = await Promise.all([
      TemperatureRecord.find({ batch: batch._id }).sort({ recordedAt: 1 }).select('temperatureC recordedAt source -_id').lean(),
      RiskAssessment.findOne({ batch: batch._id }).sort({ createdAt: -1 }).select('score category priority explanation createdAt -_id').lean(),
      Inspection.find({ batch: batch._id }).sort({ createdAt: -1 }).select('status outcome completedAt -_id').lean(),
      SupplyChainEvent.find({ batch: batch._id }).sort({ occurredAt: 1 }).select('stage location occurredAt -_id').lean(),
    ]);

    const profile = CATEGORY_PROFILES[batch.category] || CATEGORY_PROFILES.Finfish;
    res.json({
      batch: {
        batchCode: batch.batchCode,
        productName: batch.productName,
        category: batch.category,
        quantityKg: batch.quantityKg,
        sourceLocation: batch.sourceLocation,
        collectionTime: batch.collectionTime,
        storageType: batch.storageType,
        transportCondition: batch.transportCondition,
        status: batch.status,
        currentTemperature: batch.currentTemperature,
        riskScore: batch.riskScore,
        riskCategory: batch.riskCategory,
        isDemo: batch.isDemo,
        thresholdC: profile.tempMaxC,
        minTempC: profile.tempMinC,
      },
      assessment: latestAssessment,
      temperatures,
      inspections,
      events,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
