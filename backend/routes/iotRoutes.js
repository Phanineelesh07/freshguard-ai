const crypto = require('crypto');
const express = require('express');
const Batch = require('../models/Batch');
const TemperatureRecord = require('../models/TemperatureRecord');
const { getSetting, reassessBatch, ensurePendingInspection, refreshAlerts } = require('../utils/batchService');

const router = express.Router();

// POST /api/iot/readings — for ESP32 + DS18B20 temperature loggers
// Header: X-Device-Key: <key from Settings>
router.post('/readings', async (req, res, next) => {
  try {
    const configured = await getSetting('iot_device_key');
    if (!configured) {
      return res.status(503).json({ error: 'IoT API is disabled. Generate a device key in Settings.' });
    }
    const provided = String(req.headers['x-device-key'] || '');
    const match =
      provided.length === configured.length &&
      crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(configured));
    if (!match) {
      return res.status(401).json({ error: 'Invalid device key.' });
    }

    const code = String(req.body?.batch_id || req.body?.batchCode || '').toUpperCase();
    const temp = Number(req.body?.temperature_c ?? req.body?.temperatureC);
    const deviceId = String(req.body?.device_id || req.body?.deviceId || 'ESP32').slice(0, 60);

    if (!code || !Number.isFinite(temp) || temp < -40 || temp > 60) {
      return res.status(400).json({ error: 'Provide valid batch_id and temperature_c (-40 to 60).' });
    }

    const batch = await Batch.findOne({ batchCode: code });
    if (!batch) return res.status(404).json({ error: `Batch ${code} not found.` });

    const rec = await TemperatureRecord.create({
      batch: batch._id,
      batchCode: batch.batchCode,
      temperatureC: Math.round(temp * 10) / 10,
      recordedAt: new Date(),
      source: 'sensor',
      deviceId,
      note: 'IoT sensor reading',
    });

    const { result } = await reassessBatch(batch);
    await ensurePendingInspection(batch);
    await refreshAlerts();

    res.status(201).json({
      ok: true,
      readingId: rec._id,
      batchCode: batch.batchCode,
      riskScore: result.score,
      riskCategory: result.category,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
