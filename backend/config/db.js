const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

let memoryServer = null;

async function connectDB() {
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/freshguard';
  const isLocalDefault = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(uri);

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: isLocalDefault ? 2500 : 10000 });
    console.log(`MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);
    return;
  } catch (err) {
    // Only fall back to bundled local mongod when using localhost in dev
    if (!isLocalDefault || process.env.NODE_ENV === 'production') {
      throw err;
    }
    let MongoMemoryServer;
    try {
      ({ MongoMemoryServer } = require('mongodb-memory-server'));
    } catch {
      console.error('\nMongoDB is not running at 127.0.0.1:27017.');
      console.error('Fix: Either paste a free MongoDB Atlas URI into backend/.env (MONGO_URI=mongodb+srv://...)');
      console.error('     OR install & start MongoDB Community Server locally.\n');
      throw err;
    }
    console.log('No MongoDB running on 127.0.0.1:27017 — starting local embedded MongoDB...');
    const dbPath = path.join(__dirname, '..', 'data', 'db');
    fs.mkdirSync(dbPath, { recursive: true });
    memoryServer = await MongoMemoryServer.create({
      instance: { dbPath, storageEngine: 'wiredTiger' },
    });
    const memUri = memoryServer.getUri('freshguard');
    await mongoose.connect(memUri);
    console.log(`Embedded MongoDB connected (data saved in backend/data/db)`);
  }
}

async function closeDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

module.exports = connectDB;
module.exports.closeDB = closeDB;
