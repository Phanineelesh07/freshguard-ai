require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const { initDatabase } = require('./seed');

const authRoutes = require('./routes/authRoutes');
const batchRoutes = require('./routes/batchRoutes');
const inspectionRoutes = require('./routes/inspectionRoutes');
const alertRoutes = require('./routes/alertRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const toolRoutes = require('./routes/toolRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const iotRoutes = require('./routes/iotRoutes');
const publicRoutes = require('./routes/publicRoutes');

const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL ? process.env.CLIENT_URL.split(',') : true,
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'FreshGuard AI API', time: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/batches', batchRoutes);
app.use('/api/inspections', inspectionRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/tools', toolRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/iot', iotRoutes);
app.use('/api/public', publicRoutes);

// 404 for unknown API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

// Central error handler
app.use((err, req, res, _next) => {
  console.error(err);
  if (err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid ID format.' });
  }
  if (err.code === 11000) {
    return res.status(409).json({ error: 'Duplicate record already exists.' });
  }
  res.status(500).json({ error: err.message || 'Internal server error.' });
});

const PORT = process.env.PORT || 5000;

connectDB()
  .then(async () => {
    await initDatabase({ withDemo: process.env.SKIP_DEMO_SEED !== 'true' });
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`FreshGuard API running on http://localhost:${PORT}`);
    });
    const shutdown = async () => {
      server.close();
      await connectDB.closeDB();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  })
  .catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
