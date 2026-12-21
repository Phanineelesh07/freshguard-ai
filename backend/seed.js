require('dotenv').config();
const connectDB = require('./config/db');
const User = require('./models/User');
const Batch = require('./models/Batch');
const TemperatureRecord = require('./models/TemperatureRecord');
const RiskAssessment = require('./models/RiskAssessment');
const Inspection = require('./models/Inspection');
const SupplyChainEvent = require('./models/SupplyChainEvent');
const Alert = require('./models/Alert');
const Setting = require('./models/Setting');
const {
  DEFAULT_SETTINGS,
  generateBatchCode,
  reassessBatch,
  ensurePendingInspection,
  addUpdateAlert,
  refreshAlerts,
} = require('./utils/batchService');

const DEMO_BATCHES = [
  ['Seer Fish (Vanjaram)', 'Finfish', 180, 'Ramana Fishing Group', 'Kakinada Fishing Harbour', 10, 'Ice (flake / slurry)', 'Refrigerated truck', 0, 'Good', 2.0, 0.3, 750, 'In Transit'],
  ['Vannamei Shrimp', 'Shrimp / Prawn', 420, 'Bhimavaram Aqua Farmers Co-op', 'Bhimavaram, West Godavari', 30, 'Insulated ice box', 'Insulated van', 3, 'Fair', 4.5, 1.2, 420, 'In Transit'],
  ['Indian Mackerel', 'Finfish', 260, 'Satyam Boat Owners', 'Visakhapatnam Fishing Harbour', 40, 'Ambient (no cooling)', 'Open vehicle', 4, 'Poor', 9.0, 2.0, 220, 'In Storage'],
  ['Mud Crab', 'Crab / Lobster', 75, 'Nizampatnam Crab Traders', 'Nizampatnam, Bapatla', 20, 'Insulated ice box', 'Two-wheeler / auto', 2, 'Fair', 6.5, 1.5, 900, 'In Storage'],
  ['Black Pomfret', 'Finfish', 95, 'Lakshmi Marine Exports', 'Machilipatnam Harbour', 6, 'Cold room', 'Not yet transported', 0, 'Good', 1.5, 0.3, 680, 'In Storage'],
  ['Tiger Prawn', 'Shrimp / Prawn', 150, 'Krishna Delta Aquaculture', 'Machilipatnam, Krishna', 26, 'Ice (flake / slurry)', 'Refrigerated truck', 1, 'Good', 3.2, 0.8, 780, 'In Transit'],
  ['Indian Squid', 'Mollusc / Squid', 120, 'Bheemili Fishers Union', 'Bheemunipatnam', 18, 'Chilled display', 'Insulated van', 1, 'Fair', 4.8, 1.0, 340, 'In Storage'],
  ['Oil Sardine', 'Finfish', 600, 'Uppada Fishermen Society', 'Uppada, Kakinada', 26, 'Ice (flake / slurry)', 'Insulated van', 0.5, 'Good', 3.0, 0.7, 120, 'In Storage'],
  ['Ribbonfish', 'Finfish', 300, 'Krishnapatnam Fish Traders', 'Krishnapatnam Port, Nellore', 52, 'Cold room', 'Refrigerated truck', 2, 'Fair', 3.8, 1.1, 160, 'Delivered'],
  ['Frozen Shrimp Blocks', 'Frozen Seafood', 500, 'Vizag Seafood Processors', 'Visakhapatnam SEZ', 72, 'Freezer', 'Refrigerated truck', 0, 'Good', -19.5, 0.8, 520, 'In Storage'],
  ['Dried Anchovy (Nethili)', 'Dried Fish', 80, "Mutyalampadu Women's SHG", 'Mutyalampadu, Machilipatnam', 96, 'Ambient (no cooling)', 'Not yet transported', 0, 'Good', 27.0, 1.5, 400, 'In Storage'],
  ['Banganapalli Mango', 'Fruits', 900, 'Kurnool Mango Growers', 'Banaganapalle, Nandyal', 40, 'Ambient (no cooling)', 'Open vehicle', 5, 'Fair', 29.0, 2.0, 70, 'In Transit'],
];

const INSPECTORS = ['K. Srinivas (QC)', 'P. Anitha (QC)', 'M. Rao (Cold-store)', 'S. Fatima (QC)'];

async function ensureDefaults() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const exists = await Setting.exists({ key });
    if (!exists) await Setting.create({ key, value });
  }

  // Remove legacy demo operator account and migrate any remaining operator role to inspector
  await User.deleteOne({ username: 'operator' });
  await User.updateMany({ role: 'operator' }, { $set: { role: 'inspector' } });

  // Create default demo accounts (admin + 4 inspectors with assigned state regions) if none exist
  const defaults = [
    ['admin', 'Demo Administrator', 'admin@freshguard.local', 'admin', 'freshguard', 'All India'],
    ['inspector', 'K. Srinivas (QC)', 'inspector@freshguard.local', 'inspector', 'freshguard', 'Andhra Pradesh'],
    ['anitha', 'P. Anitha (QC)', 'anitha@freshguard.local', 'inspector', 'freshguard', 'Andhra Pradesh'],
    ['rao', 'M. Rao (Cold-store)', 'rao@freshguard.local', 'inspector', 'freshguard', 'Tamil Nadu'],
    ['fatima', 'S. Fatima (QC)', 'fatima@freshguard.local', 'inspector', 'freshguard', 'Maharashtra'],
  ];
  for (const [username, fullName, email, role, password, region] of defaults) {
    const existing = await User.findOne({ username });
    if (!existing) {
      const u = new User({ username, fullName, email, organization: 'FreshGuard Demo Cooperative', role, region, language: 'en' });
      await u.setPassword(password);
      await u.save();
    } else if (role === 'inspector' && (!existing.region || existing.region === 'All India')) {
      existing.region = region;
      await existing.save();
    }
  }

  // Link existing inspections missing inspectorId to matching Inspector user accounts
  const inspectors = await User.find({ role: 'inspector' }).select('_id fullName').lean();
  for (const inspUser of inspectors) {
    await Inspection.updateMany(
      { inspector: inspUser.fullName, $or: [{ inspectorId: null }, { inspectorId: { $exists: false } }] },
      { $set: { inspectorId: inspUser._id } }
    );
  }
}

async function clearDemoData() {
  const demoBatches = await Batch.find({ isDemo: true }).select('_id').lean();
  const ids = demoBatches.map((b) => b._id);
  if (ids.length) {
    await Promise.all([
      TemperatureRecord.deleteMany({ batch: { $in: ids } }),
      RiskAssessment.deleteMany({ batch: { $in: ids } }),
      Inspection.deleteMany({ batch: { $in: ids } }),
      SupplyChainEvent.deleteMany({ batch: { $in: ids } }),
      Alert.deleteMany({ batch: { $in: ids } }),
    ]);
    await Batch.deleteMany({ _id: { $in: ids } });
  }
  return ids.length;
}

async function loadDemoData() {
  const now = Date.now();
  const admin = await User.findOne({ username: 'admin' }).lean();
  const created = [];

  for (let i = 0; i < DEMO_BATCHES.length; i++) {
    const [name, cat, kg, supplier, src, hrs, storage, transport, delay, handling, base, drift, price, status] =
      DEMO_BATCHES[i];
    const collected = new Date(now - hrs * 36e5);
    const batchCode = await generateBatchCode(collected);

    const b = await Batch.create({
      batchCode,
      productName: name,
      category: cat,
      quantityKg: kg,
      supplierName: supplier,
      sourceLocation: src,
      region: 'Andhra Pradesh',
      collectionTime: collected,
      storageStartTime: new Date(collected.getTime() + 36e5),
      storageType: storage,
      transportCondition: transport,
      transportDelayHours: delay,
      handlingCondition: handling,
      expectedDelivery: new Date(collected.getTime() + (hrs + 12) * 36e5),
      pricePerKg: price,
      status,
      isDemo: true,
      notes: 'Demonstration batch — not a real consignment.',
      createdBy: admin ? admin._id : null,
      createdAt: new Date(collected.getTime() + 30 * 60e3),
    });

    // Simulated temperature history every ~3 hours (batch index 7 has a monitoring gap)
    const lastOffsetHrs = i === 7 ? 16 : 0.5 + (i % 3) * 0.7;
    const records = [];
    for (let t = collected.getTime() + 36e5; t <= now - lastOffsetHrs * 36e5; t += 3 * 36e5) {
      const noise = (Math.random() - 0.5) * 2 * drift;
      const spike = Math.random() < 0.14 ? 2 + Math.random() * 4 : 0;
      const temp = Math.round((base + noise + spike) * 10) / 10;
      records.push({
        batch: b._id,
        batchCode: b.batchCode,
        temperatureC: temp,
        recordedAt: new Date(t),
        source: 'simulated',
        deviceId: 'SIM-DEMO',
        note: 'Demo data (simulated)',
      });
    }
    if (records.length) {
      await TemperatureRecord.insertMany(records);
      b.currentTemperature = records[records.length - 1].temperatureC;
      await b.save();
    }

    // Supply chain stages
    const stages = [
      ['Fisherman / Farm', src, supplier, collected],
      ['Collection Centre', `${src.split(',')[0]} Collection Centre`, 'Landing centre staff', new Date(collected.getTime() + 36e5)],
    ];
    if (hrs > 8) {
      stages.push(['Cold Storage', i % 2 ? 'Kakinada Cold Storage Hub' : 'Vijayawada Cold Store', 'Cold-store operator', new Date(collected.getTime() + 3 * 36e5)]);
    }
    if (status === 'In Transit' || status === 'Delivered') {
      stages.push(['Distributor', i % 2 ? 'Vijayawada Wholesale Market' : 'Hyderabad Distributor', 'AP Fresh Distributors', new Date(collected.getTime() + Math.min(hrs - 1, 8) * 36e5)]);
    }
    if (status === 'Delivered') {
      stages.push(['Retailer', 'Hyderabad Retail Outlet', 'City Fresh Mart', new Date(collected.getTime() + (hrs - 2) * 36e5)]);
    }
    await SupplyChainEvent.insertMany(
      stages.map(([stage, location, responsible, occurredAt]) => ({
        batch: b._id,
        batchCode: b.batchCode,
        stage,
        location,
        responsible,
        occurredAt,
        notes: 'Demo journey stage',
      }))
    );

    await reassessBatch(b, new Date(now));
    created.push(b);
  }

  for (let j = 0; j < created.length; j++) {
    const b = created[j];
    if (b.status === 'Delivered') {
      await Inspection.create({
        batch: b._id,
        batchCode: b.batchCode,
        status: 'Completed',
        inspector: INSPECTORS[0],
        outcome: 'Accepted with conditions',
        rejectedKg: 18,
        notes: 'Demo record: minor texture issues in 18 kg.',
        completedAt: new Date(now - 2 * 36e5),
      });
    } else if (j === 1) {
      await Inspection.create({
        batch: b._id,
        batchCode: b.batchCode,
        status: 'In Progress',
        inspector: INSPECTORS[1],
        notes: 'Demo record: sensory check started.',
      });
    } else if (j === 4) {
      await Inspection.create({
        batch: b._id,
        batchCode: b.batchCode,
        status: 'Completed',
        inspector: INSPECTORS[3],
        outcome: 'Accepted',
        rejectedKg: 0,
        notes: 'Demo record: routine check passed.',
        completedAt: new Date(now - 3 * 36e5),
      });
    }
    await ensurePendingInspection(b);
    await addUpdateAlert(
      b,
      `Batch registered — ${b.batchCode}`,
      `${b.productName} (${b.quantityKg} kg) from ${b.sourceLocation} (demo).`,
      'registered'
    );
  }

  // Backdate a couple of pending inspections so delayed inspection alerts appear
  const pending = await Inspection.find({ status: 'Pending' });
  for (let k = 0; k < pending.length; k++) {
    pending[k].createdAt = new Date(now - (4 + k * 2.5) * 36e5);
    pending[k].inspector = pending[k].inspector || (k % 2 === 0 ? INSPECTORS[k % INSPECTORS.length] : '');
    await pending[k].save();
  }

  await refreshAlerts();
  return created.length;
}

const REGIONAL_EXTRA_BATCHES = [
  // [region, product, category, kg, supplier, src, hrs, storage, transport, delay, handling, base, drift, price, status]
  ['Tamil Nadu', 'Red Snapper', 'Finfish', 210, 'Kasimedu Boat Association', 'Chennai Kasimedu Harbour', 14, 'Ice (flake / slurry)', 'Insulated van', 1, 'Good', 2.6, 0.5, 580, 'In Transit'],
  ['Tamil Nadu', 'Sea Tiger Shrimp', 'Shrimp / Prawn', 160, 'Pearl City Marine Co-op', 'Thoothukudi Harbour', 28, 'Insulated ice box', 'Open vehicle', 3, 'Fair', 6.4, 1.3, 690, 'In Storage'],
  ['Kerala', 'Karimeen (Pearl Spot)', 'Finfish', 110, 'Vembanad Fisher Co-op', 'Kochi Fishing Harbour', 9, 'Cold room', 'Refrigerated truck', 0, 'Good', 1.8, 0.3, 620, 'In Storage'],
  ['Kerala', 'Cuttlefish', 'Mollusc / Squid', 140, 'Neendakara Union', 'Kollam Port', 26, 'Insulated ice box', 'Insulated van', 2, 'Fair', 5.8, 1.1, 410, 'In Transit'],
  ['Maharashtra', 'Bombay Duck (Bombil)', 'Finfish', 240, 'Sassoon Dock Collective', 'Mumbai Sassoon Dock', 34, 'Ambient (no cooling)', 'Open vehicle', 3, 'Poor', 8.5, 1.5, 290, 'In Storage'],
  ['Maharashtra', 'Alphonso Mango', 'Fruits', 480, 'Ratnagiri Growers Guild', 'Ratnagiri, Konkan', 18, 'Cold room', 'Insulated van', 0.5, 'Good', 11.2, 0.6, 350, 'In Transit'],
  ['Gujarat', 'White Pomfret', 'Finfish', 310, 'Veraval Marine Exports', 'Veraval Harbour', 16, 'Ice (flake / slurry)', 'Refrigerated truck', 1, 'Good', 2.4, 0.4, 720, 'In Transit'],
  ['Gujarat', 'Ribbonfish Frozen', 'Frozen Seafood', 450, 'Porbandar Cold Chain', 'Porbandar Port', 60, 'Freezer', 'Refrigerated truck', 0, 'Good', -18.8, 0.6, 260, 'In Storage'],
  ['Odisha', 'Chilika Mud Crab', 'Crab / Lobster', 90, 'Chilika Crab Traders', 'Paradip Port', 22, 'Insulated ice box', 'Two-wheeler / auto', 2, 'Fair', 6.2, 1.2, 850, 'In Storage'],
  ['Odisha', 'Hilsa (Ilish)', 'Finfish', 175, 'Puri Coastal Society', 'Puri Landing Centre', 12, 'Ice (flake / slurry)', 'Insulated van', 1, 'Good', 2.9, 0.5, 920, 'In Transit'],
  ['West Bengal', 'Rohu (Rui)', 'Finfish', 260, 'Digha Fishers Group', 'Digha Mohana', 24, 'Insulated ice box', 'Insulated van', 2, 'Fair', 5.2, 1.1, 240, 'In Storage'],
  ['West Bengal', 'Giant Freshwater Prawn', 'Shrimp / Prawn', 190, 'Kolkata Aqua Traders', 'Haldia / Kolkata', 36, 'Ambient (no cooling)', 'Open vehicle', 3.5, 'Poor', 8.8, 1.4, 540, 'In Storage'],
];

async function createDemoBatchRecord(spec, adminId, now) {
  const [region, name, cat, kg, supplier, src, hrs, storage, transport, delay, handling, base, drift, price, status] = spec;
  const collected = new Date(now - hrs * 36e5);
  const batchCode = await generateBatchCode(collected);

  const b = await Batch.create({
    batchCode,
    productName: name,
    category: cat,
    quantityKg: kg,
    supplierName: supplier,
    sourceLocation: src,
    region,
    collectionTime: collected,
    storageStartTime: new Date(collected.getTime() + 36e5),
    storageType: storage,
    transportCondition: transport,
    transportDelayHours: delay,
    handlingCondition: handling,
    expectedDelivery: new Date(collected.getTime() + (hrs + 12) * 36e5),
    pricePerKg: price,
    status,
    isDemo: true,
    notes: 'Demonstration batch — not a real consignment.',
    createdBy: adminId || null,
    createdAt: new Date(collected.getTime() + 30 * 60e3),
  });

  const records = [];
  for (let t = collected.getTime() + 36e5; t <= now - 0.8 * 36e5; t += 3 * 36e5) {
    const temp = Math.round((base + (Math.random() - 0.5) * 2 * drift) * 10) / 10;
    records.push({
      batch: b._id,
      batchCode: b.batchCode,
      temperatureC: temp,
      recordedAt: new Date(t),
      source: 'simulated',
      deviceId: 'SIM-DEMO',
      note: 'Demo data (simulated)',
    });
  }
  if (records.length) {
    await TemperatureRecord.insertMany(records);
    b.currentTemperature = records[records.length - 1].temperatureC;
    await b.save();
  }

  await SupplyChainEvent.insertMany([
    { batch: b._id, batchCode: b.batchCode, stage: 'Fisherman / Farm', location: src, responsible: supplier, occurredAt: collected, notes: 'Demo journey stage' },
    { batch: b._id, batchCode: b.batchCode, stage: 'Collection Centre', location: `${src.split(',')[0]} Collection Centre`, responsible: 'Landing centre staff', occurredAt: new Date(collected.getTime() + 36e5), notes: 'Demo journey stage' },
  ]);

  await reassessBatch(b, new Date(now));
  await ensurePendingInspection(b);
  await addUpdateAlert(b, `Batch registered — ${b.batchCode}`, `${b.productName} (${b.quantityKg} kg) in ${region} (demo).`, 'registered');
  return b;
}

async function ensureRegionalDemoData() {
  // Backfill region on older batches created before multi-region support
  await Batch.updateMany(
    { $or: [{ region: { $exists: false } }, { region: null }, { region: '' }] },
    { $set: { region: 'Andhra Pradesh' } }
  );

  const admin = await User.findOne({ username: 'admin' }).lean();
  const now = Date.now();
  let added = 0;
  for (const spec of REGIONAL_EXTRA_BATCHES) {
    const [region, productName] = spec;
    const exists = await Batch.exists({ region, productName, isDemo: true });
    if (!exists) {
      await createDemoBatchRecord(spec, admin?._id, now);
      added++;
    }
  }
  if (added > 0) {
    await refreshAlerts();
    console.log(`Seeded ${added} regional demo batches across India.`);
  }
}

async function initDatabase({ withDemo = true } = {}) {
  await ensureDefaults();
  if (withDemo && (await Batch.countDocuments()) === 0) {
    const count = await loadDemoData();
    console.log(`Seeded ${count} demo batches.`);
  }
  if (withDemo) {
    await ensureRegionalDemoData();
  }
}

module.exports = { ensureDefaults, clearDemoData, loadDemoData, ensureRegionalDemoData, initDatabase };

if (require.main === module) {
  connectDB()
    .then(async () => {
      await ensureDefaults();
      const cleared = await clearDemoData();
      const added = await loadDemoData();
      console.log(`Reset demo data: cleared ${cleared}, loaded ${added} batches.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
