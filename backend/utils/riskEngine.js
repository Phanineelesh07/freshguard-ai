// FreshGuard AI — Transparent Rule-Based Preliminary Risk Engine (0–100)
// Ranks inspection priority. Not a freshness measurement or food-safety certificate.

const ENGINE_VERSION = 'rule-baseline-1.0';

const CATEGORY_PROFILES = {
  Finfish: { tempMinC: 0, tempMaxC: 4, refHours: 48 },
  'Shrimp / Prawn': { tempMinC: 0, tempMaxC: 4, refHours: 36 },
  'Crab / Lobster': { tempMinC: 0, tempMaxC: 4, refHours: 24 },
  'Mollusc / Squid': { tempMinC: 0, tempMaxC: 4, refHours: 36 },
  'Frozen Seafood': { tempMinC: -25, tempMaxC: -18, refHours: 720 },
  'Dried Fish': { tempMinC: 0, tempMaxC: 30, refHours: 720 },
  Fruits: { tempMinC: 2, tempMaxC: 13, refHours: 120 },
  Vegetables: { tempMinC: 1, tempMaxC: 10, refHours: 96 },
};

const CATEGORIES = Object.keys(CATEGORY_PROFILES);

const STORAGE_TYPES = {
  'Ice (flake / slurry)': 0,
  'Cold room': 0,
  Freezer: 0,
  'Chilled display': 3,
  'Insulated ice box': 4,
  'Ambient (no cooling)': 14,
};

const TRANSPORT_CONDITIONS = {
  'Not yet transported': 0,
  'Refrigerated truck': 0,
  'Insulated van': 4,
  'Open vehicle': 10,
  'Two-wheeler / auto': 8,
};

const HANDLING_CONDITIONS = {
  Good: 0,
  Fair: 7,
  Poor: 15,
};

const MAX_POINTS = {
  temperatureLevel: 25,
  temperatureExcursions: 15,
  storageDuration: 25,
  handling: 15,
  storageType: 14,
  transport: 10,
  transportDelay: 10,
  missingMonitoring: 10,
};

const RISK_BANDS = [
  { min: 75, category: 'Critical', priority: 'P1 - Inspect immediately' },
  { min: 55, category: 'High', priority: 'P2 - Inspect within 2 hours' },
  { min: 30, category: 'Medium', priority: 'P3 - Inspect today' },
  { min: 0, category: 'Low', priority: 'P4 - Routine check' },
];

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const round1 = (v) => Math.round(v * 10) / 10;

function categorize(score) {
  return RISK_BANDS.find((b) => score >= b.min) || RISK_BANDS[RISK_BANDS.length - 1];
}

function assessRisk(input) {
  const profile = CATEGORY_PROFILES[input.category] || CATEGORY_PROFILES.Finfish;
  const tmax = profile.tempMaxC;
  const factors = [];
  const recs = [];

  // 1. Temperature level (worst of last 12 readings)
  let temps = Array.isArray(input.temperatures) ? [...input.temperatures] : [];
  if (input.currentTemperature !== null && input.currentTemperature !== undefined && temps.length === 0) {
    temps = [Number(input.currentTemperature)];
  }
  if (temps.length > 0) {
    const worst = Math.max(...temps.slice(-12));
    const excess = Math.max(0, worst - tmax);
    const pts = clamp(excess * 4, 0, MAX_POINTS.temperatureLevel);
    const detail =
      excess > 0
        ? `Highest recent reading ${worst.toFixed(1)}°C vs max ${tmax}°C (${excess.toFixed(1)}°C above).`
        : `Recent readings within reference max of ${tmax}°C.`;
    factors.push({ key: 'temperature_level', label: 'Temperature level', points: pts, maxPoints: MAX_POINTS.temperatureLevel, detail });
    if (excess > 0) {
      recs.push(`Bring temperature back to ${profile.tempMinC}–${tmax}°C (re-ice or move to cold room) and log a fresh reading.`);
    }
  } else {
    factors.push({
      key: 'temperature_level',
      label: 'Temperature level',
      points: 0,
      maxPoints: MAX_POINTS.temperatureLevel,
      detail: 'No temperature data recorded.',
    });
  }

  // 2. Temperature excursions (degree-hours above threshold)
  if (temps.length > 0) {
    const intervals = Array.isArray(input.readingIntervalHours) && input.readingIntervalHours.length === temps.length
      ? input.readingIntervalHours
      : temps.map(() => 1);
    let degreeHours = 0;
    let excursions = 0;
    for (let i = 0; i < temps.length; i++) {
      if (temps[i] > tmax) {
        excursions++;
        degreeHours += (temps[i] - tmax) * intervals[i];
      }
    }
    const pts = clamp(degreeHours, 0, MAX_POINTS.temperatureExcursions);
    factors.push({
      key: 'temperature_excursions',
      label: 'Temperature excursions',
      points: pts,
      maxPoints: MAX_POINTS.temperatureExcursions,
      detail: `${excursions} of ${temps.length} readings above ${tmax}°C (~${degreeHours.toFixed(1)} °C·h exposure).`,
    });
    if (excursions >= 2) {
      recs.push('Repeated temperature spikes detected: check ice ratio, door seal, and sensor placement.');
    }
  }

  // 3. Storage duration relative to operational window
  const hours = Math.max(0, Number(input.hoursSinceCollection) || 0);
  const ratio = profile.refHours ? hours / profile.refHours : 0;
  const durPts = clamp(ratio * MAX_POINTS.storageDuration, 0, MAX_POINTS.storageDuration);
  factors.push({
    key: 'storage_duration',
    label: 'Storage duration',
    points: durPts,
    maxPoints: MAX_POINTS.storageDuration,
    detail: `${hours.toFixed(1)} h since collection; reference window for ${input.category} is ${profile.refHours} h (${Math.round(ratio * 100)}% used).`,
  });
  if (ratio >= 0.75) {
    recs.push('Batch is late in its operational window: prioritize dispatch or sale (FEFO).');
  }

  // 4. Handling
  const hPts = HANDLING_CONDITIONS[input.handlingCondition] ?? 7;
  factors.push({
    key: 'handling',
    label: 'Handling condition',
    points: hPts,
    maxPoints: MAX_POINTS.handling,
    detail: `Handling recorded as '${input.handlingCondition}'.`,
  });
  if (hPts > 0) recs.push('Improve handling: avoid crushing, direct sun, and repeated re-packing.');

  // 5. Storage type
  let sPts = STORAGE_TYPES[input.storageType] ?? 4;
  if (input.category === 'Dried Fish' && input.storageType === 'Ambient (no cooling)') {
    sPts = 2;
  }
  factors.push({
    key: 'storage_type',
    label: 'Storage type',
    points: sPts,
    maxPoints: MAX_POINTS.storageType,
    detail: `Stored in '${input.storageType}'.`,
  });
  if (sPts >= 10) recs.push('Move the batch to iced or refrigerated storage as soon as possible.');

  // 6. Transport
  const tPts = TRANSPORT_CONDITIONS[input.transportCondition] ?? 4;
  factors.push({
    key: 'transport',
    label: 'Transport condition',
    points: tPts,
    maxPoints: MAX_POINTS.transport,
    detail: `Transport recorded as '${input.transportCondition}'.`,
  });
  if (tPts >= 8) recs.push('Use insulated or refrigerated transport and cover the load with ice.');

  // 7. Delay
  const delay = Math.max(0, Number(input.transportDelayHours) || 0);
  const dPts = clamp(delay * 2, 0, MAX_POINTS.transportDelay);
  factors.push({
    key: 'transport_delay',
    label: 'Transport delay',
    points: dPts,
    maxPoints: MAX_POINTS.transportDelay,
    detail: `${delay.toFixed(1)} h of recorded delay.`,
  });
  if (delay >= 2) recs.push('Delay recorded: notify receiver and top up ice before transit continues.');

  // 8. Missing monitoring
  let mPts = 0;
  let mDetail = 'Monitoring is up to date.';
  if (temps.length === 0) {
    mPts = MAX_POINTS.missingMonitoring;
    mDetail = 'No temperature readings recorded for this batch.';
  } else if (input.hoursSinceLastReading !== null && input.hoursSinceLastReading !== undefined && input.hoursSinceLastReading > 6) {
    mPts = clamp(input.hoursSinceLastReading - 6, 0, MAX_POINTS.missingMonitoring);
    mDetail = `Last reading was ${input.hoursSinceLastReading.toFixed(1)} h ago (expected every <= 6 h).`;
  }
  factors.push({
    key: 'missing_monitoring',
    label: 'Missing monitoring data',
    points: mPts,
    maxPoints: MAX_POINTS.missingMonitoring,
    detail: mDetail,
  });
  if (mPts > 0) recs.push('Log a fresh temperature reading — missing data increases uncertainty.');

  // Combine
  const roundedFactors = factors.map((f) => ({ ...f, points: round1(f.points) }));
  const total = round1(clamp(roundedFactors.reduce((sum, f) => sum + f.points, 0), 0, 100));
  const band = categorize(total);

  if (band.category === 'High' || band.category === 'Critical') {
    recs.unshift('Arrange a physical quality inspection (sensory check and, if needed, lab test) before sale.');
  }
  if (recs.length === 0) {
    recs.push('Conditions look under control. Continue routine monitoring.');
  }

  const top = [...roundedFactors].filter((f) => f.points > 0).sort((a, b) => b.points - a.points).slice(0, 3);
  const explanation =
    top.length > 0
      ? `Preliminary risk score ${total}/100 (${band.category}). Top drivers: ${top
          .map((f) => `${f.label.toLowerCase()} (+${f.points})`)
          .join('; ')}. Indicates inspection priority only — not a freshness test or safety certificate.`
      : `Preliminary risk score ${total}/100 (${band.category}). No recorded rule raised a risk flag. Still follow routine checks.`;

  return {
    score: total,
    category: band.category,
    priority: band.priority,
    factors: roundedFactors,
    recommendations: [...new Set(recs)],
    explanation,
    engineVersion: ENGINE_VERSION,
  };
}

function inputsFromBatch(batch, records = [], at = new Date()) {
  const sorted = [...records].sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
  const temps = sorted.map((r) => r.temperatureC);
  const intervals = sorted.map((r, i) => {
    const nxt = i + 1 < sorted.length ? new Date(sorted[i + 1].recordedAt) : at;
    return clamp((nxt - new Date(r.recordedAt)) / 36e5, 0, 12);
  });
  const last = sorted.length > 0 ? new Date(sorted[sorted.length - 1].recordedAt) : null;
  return {
    category: batch.category,
    hoursSinceCollection: Math.max(0, (at - new Date(batch.collectionTime)) / 36e5),
    currentTemperature: batch.currentTemperature,
    temperatures: temps,
    readingIntervalHours: intervals,
    hoursSinceLastReading: last ? (at - last) / 36e5 : null,
    storageType: batch.storageType,
    transportCondition: batch.transportCondition,
    transportDelayHours: batch.transportDelayHours || 0,
    handlingCondition: batch.handlingCondition,
  };
}

function thresholdFor(category) {
  return (CATEGORY_PROFILES[category] || CATEGORY_PROFILES.Finfish).tempMaxC;
}

module.exports = {
  ENGINE_VERSION,
  CATEGORY_PROFILES,
  CATEGORIES,
  STORAGE_TYPES,
  TRANSPORT_CONDITIONS,
  HANDLING_CONDITIONS,
  MAX_POINTS,
  RISK_BANDS,
  assessRisk,
  inputsFromBatch,
  thresholdFor,
  categorize,
};
