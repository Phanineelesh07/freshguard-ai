const Batch = require('../models/Batch');
const TemperatureRecord = require('../models/TemperatureRecord');
const RiskAssessment = require('../models/RiskAssessment');
const Inspection = require('../models/Inspection');
const SupplyChainEvent = require('../models/SupplyChainEvent');
const Alert = require('../models/Alert');
const Setting = require('../models/Setting');
const { assessRisk, inputsFromBatch, thresholdFor } = require('./riskEngine');
const { regionFilter } = require('./regions');

const DEFAULT_SETTINGS = {
  default_price_per_kg: '350',
  inspection_delay_hours: '6',
  monitoring_gap_hours: '12',
  simulation_mode: 'on',
  iot_device_key: '',
  organization_name: 'FreshGuard Demo Cooperative',
};

const RISK_WEIGHT = { Low: 0.05, Medium: 0.15, High: 0.35, Critical: 0.6 };

async function getSetting(key) {
  const doc = await Setting.findOne({ key }).lean();
  return doc ? doc.value : DEFAULT_SETTINGS[key] ?? '';
}

async function getAllSettings() {
  const docs = await Setting.find().lean();
  const out = { ...DEFAULT_SETTINGS };
  for (const d of docs) out[d.key] = d.value;
  return out;
}

async function setSetting(key, value) {
  await Setting.findOneAndUpdate(
    { key },
    { $set: { value: String(value ?? '') } },
    { upsert: true, new: true }
  );
}

async function getFloatSetting(key) {
  const raw = await getSetting(key);
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : parseFloat(DEFAULT_SETTINGS[key]);
}

async function generateBatchCode(when = new Date()) {
  const y = when.getFullYear();
  const m = String(when.getMonth() + 1).padStart(2, '0');
  const d = String(when.getDate()).padStart(2, '0');
  const prefix = `FG-${y}${m}${d}-`;
  const existing = await Batch.find({ batchCode: new RegExp(`^${prefix}`) }).select('batchCode').lean();
  let maxNum = 0;
  for (const b of existing) {
    const num = parseInt(b.batchCode.split('-').pop(), 10);
    if (!Number.isNaN(num) && num > maxNum) maxNum = num;
  }
  return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
}

const RISK_ORDER = { Low: 1, Medium: 2, High: 3, Critical: 4 };

function escapeRegex(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Match alerts sent directly to a specific inspector (plus unassigned alerts so nothing is missed)
function inspectorAlertFilter(user) {
  if (!user || user.role !== 'inspector') return {};
  const patterns = [];
  if (user.fullName && user.fullName.trim()) {
    patterns.push({ targetInspector: new RegExp(`^${escapeRegex(user.fullName.trim())}$`, 'i') });
  }
  if (user.username && user.username.trim()) {
    patterns.push({ targetInspector: new RegExp(`^${escapeRegex(user.username.trim())}$`, 'i') });
  }
  return {
    $or: [
      ...patterns,
      { targetInspector: '' },
      { targetInspector: { $exists: false } },
    ],
  };
}

async function reassessBatch(batch, at = new Date()) {
  const prevCategory = batch.riskCategory || 'Low';
  const prevScore = Number.isFinite(batch.riskScore) ? batch.riskScore : 0;
  const [hadPriorAssessment, openInsp] = await Promise.all([
    RiskAssessment.exists({ batch: batch._id }),
    Inspection.findOne({ batch: batch._id, status: { $ne: 'Completed' } }).select('inspector').lean(),
  ]);
  const assignedInspector = openInsp?.inspector || '';

  const records = await TemperatureRecord.find({ batch: batch._id }).sort({ recordedAt: 1 }).lean();
  const result = assessRisk(inputsFromBatch(batch, records, at));
  batch.riskScore = result.score;
  batch.riskCategory = result.category;
  if (records.length > 0) {
    batch.currentTemperature = records[records.length - 1].temperatureC;
  }
  await batch.save();
  const assessment = await RiskAssessment.create({
    batch: batch._id,
    batchCode: batch.batchCode,
    score: result.score,
    category: result.category,
    priority: result.priority,
    factors: result.factors,
    recommendations: result.recommendations,
    explanation: result.explanation,
    engineVersion: result.engineVersion,
    createdAt: at,
  });

  // AI-assistant-style proactive alert when risk band changes or score jumps significantly
  if (hadPriorAssessment) {
    const bandChanged = prevCategory !== result.category;
    const scoreJump = Math.round((result.score - prevScore) * 10) / 10;
    if (bandChanged || Math.abs(scoreJump) >= 10) {
      const rose = (RISK_ORDER[result.category] || 0) > (RISK_ORDER[prevCategory] || 0) || scoreJump > 0;
      const topDriver = [...(result.factors || [])]
        .filter((f) => f.points > 0)
        .sort((a, b) => b.points - a.points)[0];
      const driverText = topDriver ? ` Main factor: ${topDriver.label.toLowerCase()} (+${topDriver.points}).` : '';
      const actionText =
        result.category === 'Critical'
          ? 'Please inspect immediately and verify cold storage.'
          : result.category === 'High'
          ? 'Please prioritize physical inspection.'
          : result.category === 'Medium' && rose
          ? 'Keep under close monitoring and check temperature logs.'
          : 'Risk condition improved — continue routine checks.';
      const severity =
        result.category === 'Critical'
          ? 'critical'
          : rose && ['Medium', 'High'].includes(result.category)
          ? 'warning'
          : 'info';
      const title = bandChanged
        ? `Risk changed ${prevCategory} → ${result.category} — ${batch.productName} (${batch.batchCode})`
        : `Risk ${scoreJump > 0 ? 'jumped' : 'dropped'} ${scoreJump > 0 ? `+${scoreJump}` : scoreJump} pts — ${batch.productName} (${batch.batchCode})`;

      await addAlert(`riskchg:${batch.batchCode}:${prevCategory}:${result.category}:${Date.now()}`, {
        batch: batch._id,
        batchCode: batch.batchCode,
        alertType: 'risk_change',
        severity,
        title,
        message: `AI Alert: ${batch.productName} (${batch.quantityKg} kg) moved from ${prevScore}/100 to ${result.score}/100.${driverText} ${actionText}`,
        targetInspector: assignedInspector,
        targetRole: 'inspector',
      });
    }
  }

  return { result, assessment };
}

function defaultDelayHoursFor(riskCategory, highFallback = 6) {
  if (riskCategory === 'Critical') return 2;
  if (riskCategory === 'High') return highFallback || 6;
  if (riskCategory === 'Medium') return 12;
  return 24;
}

async function ensurePendingInspection(batch) {
  if (!['High', 'Critical'].includes(batch.riskCategory)) return null;
  const open = await Inspection.findOne({ batch: batch._id, status: { $ne: 'Completed' } });
  if (open) {
    if (!open.dueAt) {
      const highLimit = await getFloatSetting('inspection_delay_hours');
      const hrs = defaultDelayHoursFor(batch.riskCategory, highLimit);
      open.targetDelayHours = hrs;
      open.dueAt = new Date(new Date(open.createdAt).getTime() + hrs * 36e5);
      await open.save();
    }
    return open;
  }
  const highLimit = await getFloatSetting('inspection_delay_hours');
  const hrs = defaultDelayHoursFor(batch.riskCategory, highLimit);
  return Inspection.create({
    batch: batch._id,
    batchCode: batch.batchCode,
    status: 'Pending',
    targetDelayHours: hrs,
    dueAt: new Date(Date.now() + hrs * 36e5),
    assignedByAdmin: false,
  });
}

async function addAlert(dedupeKey, payload) {
  try {
    const exists = await Alert.exists({ dedupeKey });
    if (exists) return null;
    return await Alert.create({ dedupeKey, ...payload });
  } catch (err) {
    if (err.code === 11000) return null;
    throw err;
  }
}

async function addUpdateAlert(batch, title, message, suffix, targetInspector = '') {
  const key = `update:${batch.batchCode}:${suffix || Date.now() + '-' + Math.random().toString(36).slice(2, 6)}`;
  return addAlert(key, {
    batch: batch._id,
    batchCode: batch.batchCode,
    alertType: 'update',
    severity: 'info',
    title,
    message,
    targetInspector: targetInspector || '',
    targetRole: 'inspector',
  });
}

let lastAlertsRefreshMs = 0;
let refreshInFlight = null;
const ALERTS_COOLDOWN_MS = 30_000;

async function refreshAlerts(force = false) {
  const nowMs = Date.now();
  if (!force && nowMs - lastAlertsRefreshMs < ALERTS_COOLDOWN_MS) {
    return;
  }
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const at = new Date();
      // 4 parallel bulk queries instead of ~80-120 sequential N+1 round-trips
      const [settings, batches, latestTemps, openInspections, existingKeys] = await Promise.all([
        getAllSettings(),
        Batch.find().lean(),
        TemperatureRecord.aggregate([
          { $sort: { recordedAt: -1 } },
          {
            $group: {
              _id: '$batch',
              tempId: { $first: '$_id' },
              temperatureC: { $first: '$temperatureC' },
              recordedAt: { $first: '$recordedAt' },
              source: { $first: '$source' },
            },
          },
        ]),
        Inspection.find({ status: { $ne: 'Completed' } }).lean(),
        Alert.find({
          alertType: { $in: ['high_risk', 'temperature', 'missing_data', 'delayed_inspection'] },
        })
          .select('dedupeKey')
          .lean(),
      ]);

      const delayLimit = parseFloat(settings.inspection_delay_hours) || 6;
      const gapLimit = parseFloat(settings.monitoring_gap_hours) || 12;
      const tempByBatch = new Map(latestTemps.map((t) => [String(t._id), t]));
      const inspByBatch = new Map();
      for (const insp of openInspections) {
        const k = String(insp.batch);
        if (!inspByBatch.has(k)) inspByBatch.set(k, []);
        inspByBatch.get(k).push(insp);
      }
      const seenKeys = new Set(existingKeys.map((a) => a.dedupeKey));
      const newAlerts = [];
      const inspUpdates = [];

      const queueAlert = (dedupeKey, payload) => {
        if (seenKeys.has(dedupeKey)) return;
        seenKeys.add(dedupeKey);
        newAlerts.push({ dedupeKey, ...payload });
      };

      for (const b of batches) {
        const bid = String(b._id);
        const openList = inspByBatch.get(bid) || [];
        const assignedInspector = openList.find((i) => i.inspector)?.inspector || '';

        if (['High', 'Critical'].includes(b.riskCategory)) {
          queueAlert(`risk:${b.batchCode}:${b.riskCategory}`, {
            batch: b._id,
            batchCode: b.batchCode,
            alertType: 'high_risk',
            severity: b.riskCategory === 'Critical' ? 'critical' : 'warning',
            title: `${b.riskCategory} risk — ${b.productName} (${b.batchCode})`,
            message: `AI Alert: ${b.productName} (${b.quantityKg} kg) is at ${b.riskScore}/100 (${b.riskCategory}). Please prioritize physical inspection.`,
            targetInspector: assignedInspector,
            targetRole: 'inspector',
          });
        }

        const last = tempByBatch.get(bid);
        const limit = thresholdFor(b.category);
        if (last && last.temperatureC > limit) {
          const tag = last.source === 'simulated' ? ' (simulated)' : '';
          queueAlert(`temp:${last.tempId}`, {
            batch: b._id,
            batchCode: b.batchCode,
            alertType: 'temperature',
            severity: 'warning',
            title: `Temperature spike — ${b.productName} (${b.batchCode})`,
            message: `AI Alert: ${b.productName} reached ${last.temperatureC.toFixed(1)}°C (max ${limit}°C)${tag}. Check cooling and re-ice promptly.`,
            targetInspector: assignedInspector,
            targetRole: 'inspector',
          });
        }

        const isActive = !['Delivered', 'Sold', 'Rejected'].includes(b.status);
        if (isActive) {
          const refTime = last ? new Date(last.recordedAt) : new Date(b.createdAt);
          const gap = (at - refTime) / 36e5;
          if (gap > gapLimit) {
            const bucket = Math.floor(gap / gapLimit);
            queueAlert(`gap:${b.batchCode}:${bucket}`, {
              batch: b._id,
              batchCode: b.batchCode,
              alertType: 'missing_data',
              severity: 'warning',
              title: `Missing temp update — ${b.productName} (${b.batchCode})`,
              message: `AI Alert: No temperature reading for ${b.productName} in ${Math.round(gap)} h (limit ${gapLimit} h). Log a fresh check.`,
              targetInspector: assignedInspector,
              targetRole: 'inspector',
            });
          }
        }

        for (const insp of openList) {
          let dueAt = insp.dueAt ? new Date(insp.dueAt) : null;
          let targetHrs = insp.targetDelayHours;
          if (!dueAt) {
            targetHrs = targetHrs || defaultDelayHoursFor(b.riskCategory, delayLimit);
            dueAt = new Date(new Date(insp.createdAt).getTime() + targetHrs * 36e5);
            inspUpdates.push({
              updateOne: {
                filter: { _id: insp._id },
                update: { $set: { targetDelayHours: targetHrs, dueAt } },
              },
            });
          }
          if (at > dueAt) {
            const overdueHrs = (at - dueAt) / 36e5;
            const who = insp.inspector ? ` Assigned to ${insp.inspector}.` : '';
            queueAlert(`delay:${insp._id}:${dueAt.getTime()}`, {
              batch: b._id,
              batchCode: b.batchCode,
              alertType: 'delayed_inspection',
              severity: ['Critical', 'High'].includes(b.riskCategory) ? 'critical' : 'warning',
              title: `Delayed inspection — ${b.productName} (${b.batchCode})`,
              message: `AI Alert: Inspection for ${b.productName} (${b.riskCategory} risk) is overdue by ${overdueHrs < 1 ? `${Math.max(1, Math.round(overdueHrs * 60))} min` : `${overdueHrs.toFixed(1)} h`} (limit ${targetHrs} h).${who} Please inspect immediately.`,
              targetInspector: insp.inspector || assignedInspector,
              targetRole: 'inspector',
            });
          }
        }
      }

      const writes = [];
      if (inspUpdates.length) writes.push(Inspection.bulkWrite(inspUpdates, { ordered: false }));
      if (newAlerts.length) writes.push(Alert.insertMany(newAlerts, { ordered: false }).catch(() => {}));
      if (writes.length) await Promise.all(writes);

      lastAlertsRefreshMs = Date.now();
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function getScopedBatchIds(activeRegion) {
  const rf = regionFilter(activeRegion);
  if (!rf.region) return null; // All India
  const rows = await Batch.find(rf).select('_id').lean();
  return rows.map((r) => r._id);
}

async function computeEconomics(priceOverride = null, preventionShare = 0.5, activeRegion = 'All India', preloadedBatches = null) {
  const rf = regionFilter(activeRegion);
  const [defaultPrice, batches] = await Promise.all([
    priceOverride ? Promise.resolve(priceOverride) : getFloatSetting('default_price_per_kg'),
    preloadedBatches ? Promise.resolve(preloadedBatches) : Batch.find(rf).sort({ riskScore: -1 }).lean(),
  ]);
  const batchIds = batches.map((b) => b._id);
  const inspections = await Inspection.find({
    status: 'Completed',
    ...(rf.region ? { batch: { $in: batchIds } } : {}),
  })
    .select('batch rejectedKg')
    .lean();
  const rejectedByBatch = {};
  for (const insp of inspections) {
    const id = String(insp.batch);
    rejectedByBatch[id] = (rejectedByBatch[id] || 0) + (insp.rejectedKg || 0);
  }

  const rows = [];
  const totals = {
    quantity: 0,
    value: 0,
    atRisk: 0,
    highValue: 0,
    actualLoss: 0,
    actualLossKg: 0,
    hypotheticalSavings: 0,
    preventionShare,
    defaultPrice,
  };
  let highAtRisk = 0;

  for (const b of batches) {
    const price = priceOverride || b.pricePerKg || defaultPrice;
    const value = b.quantityKg * price;
    const weight = RISK_WEIGHT[b.riskCategory] ?? 0.05;
    const atRisk = value * weight;
    const rejectedKg = rejectedByBatch[String(b._id)] || 0;
    const actualLoss = rejectedKg * price;

    rows.push({
      batchCode: b.batchCode,
      productName: b.productName,
      category: b.category,
      quantityKg: b.quantityKg,
      riskScore: b.riskScore,
      riskCategory: b.riskCategory,
      isDemo: b.isDemo,
      price,
      value,
      weight,
      atRisk,
      rejectedKg,
      actualLoss,
    });

    totals.quantity += b.quantityKg;
    totals.value += value;
    totals.atRisk += atRisk;
    totals.actualLossKg += rejectedKg;
    totals.actualLoss += actualLoss;
    if (b.riskCategory === 'High' || b.riskCategory === 'Critical') {
      totals.highValue += value;
      highAtRisk += atRisk;
    }
  }

  totals.hypotheticalSavings = highAtRisk * preventionShare;
  return { rows, totals };
}

async function getDashboardStats(activeRegion = 'All India', preloadedBatches = null) {
  const rf = regionFilter(activeRegion);
  const batches = preloadedBatches || (await Batch.find(rf).lean());
  const batchIds = batches.map((b) => b._id);
  const scope = rf.region ? { batch: { $in: batchIds } } : {};
  const riskCounts = { Low: 0, Medium: 0, High: 0, Critical: 0 };
  const statusCounts = {};
  let totalQuantity = 0;
  let demoBatches = 0;

  for (const b of batches) {
    riskCounts[b.riskCategory] = (riskCounts[b.riskCategory] || 0) + 1;
    statusCounts[b.status] = (statusCounts[b.status] || 0) + 1;
    totalQuantity += b.quantityKg;
    if (b.isDemo) demoBatches++;
  }

  const [openInspections, overdueInspections, tempAlerts, unreadAlerts, eco] = await Promise.all([
    Inspection.countDocuments({ ...scope, status: { $ne: 'Completed' } }),
    Inspection.countDocuments({ ...scope, status: { $ne: 'Completed' }, dueAt: { $lt: new Date() } }),
    Alert.countDocuments({ ...scope, alertType: 'temperature', resolved: false }),
    Alert.countDocuments({ ...scope, isRead: false, resolved: false }),
    computeEconomics(null, 0.5, activeRegion, batches),
  ]);

  return {
    region: activeRegion || 'All India',
    totalBatches: batches.length,
    inspectionNeeded: openInspections,
    overdueInspections,
    highRisk: riskCounts.High + riskCounts.Critical,
    critical: riskCounts.Critical,
    lowRisk: riskCounts.Low,
    mediumRisk: riskCounts.Medium,
    temperatureAlerts: tempAlerts,
    unreadAlerts,
    totalQuantity,
    valueAtRisk: eco.totals.atRisk,
    riskCounts,
    statusCounts,
    demoBatches,
  };
}

async function getRecentActivity(limit = 8, activeRegion = 'All India', scopedIdsOverride = undefined) {
  const rf = regionFilter(activeRegion);
  const scopedIds = scopedIdsOverride !== undefined ? scopedIdsOverride : rf.region ? await getScopedBatchIds(activeRegion) : null;
  const scope = scopedIds ? { batch: { $in: scopedIds } } : {};
  const [batches, inspections, events, temps] = await Promise.all([
    Batch.find(rf).sort({ createdAt: -1 }).limit(limit).lean(),
    Inspection.find(scope).sort({ updatedAt: -1 }).limit(limit).lean(),
    SupplyChainEvent.find(scope).sort({ occurredAt: -1 }).limit(limit).lean(),
    TemperatureRecord.find(scope).sort({ recordedAt: -1 }).limit(limit).lean(),
  ]);

  const items = [
    ...batches.map((b) => ({
      time: b.createdAt,
      type: 'batch',
      code: b.batchCode,
      text: `${b.batchCode} registered — ${b.productName} (${b.quantityKg} kg)`,
    })),
    ...inspections.map((i) => ({
      time: i.completedAt || i.updatedAt || i.createdAt,
      type: 'inspection',
      code: i.batchCode,
      text: `Inspection ${i.status.toLowerCase()} for ${i.batchCode}`,
    })),
    ...events.map((e) => ({
      time: e.occurredAt,
      type: 'journey',
      code: e.batchCode,
      text: `${e.batchCode} reached ${e.stage} (${e.location})`,
    })),
    ...temps.map((t) => ({
      time: t.recordedAt,
      type: 'temperature',
      code: t.batchCode,
      text: `${t.temperatureC.toFixed(1)}°C logged for ${t.batchCode}${t.source === 'simulated' ? ' (sim)' : ''}`,
    })),
  ];

  items.sort((a, b) => new Date(b.time) - new Date(a.time));
  return items.slice(0, limit);
}

async function deleteBatchCascade(batchId) {
  await Promise.all([
    TemperatureRecord.deleteMany({ batch: batchId }),
    RiskAssessment.deleteMany({ batch: batchId }),
    Inspection.deleteMany({ batch: batchId }),
    SupplyChainEvent.deleteMany({ batch: batchId }),
    Alert.deleteMany({ batch: batchId }),
  ]);
  await Batch.deleteOne({ _id: batchId });
}

module.exports = {
  DEFAULT_SETTINGS,
  RISK_WEIGHT,
  getSetting,
  getAllSettings,
  setSetting,
  getFloatSetting,
  generateBatchCode,
  reassessBatch,
  defaultDelayHoursFor,
  ensurePendingInspection,
  addAlert,
  addUpdateAlert,
  refreshAlerts,
  computeEconomics,
  getDashboardStats,
  getRecentActivity,
  getScopedBatchIds,
  inspectorAlertFilter,
  deleteBatchCascade,
};
