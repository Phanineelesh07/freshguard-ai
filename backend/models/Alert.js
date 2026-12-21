const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema(
  {
    dedupeKey: { type: String, required: true, unique: true, index: true },
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', default: null },
    batchCode: { type: String, default: '' },
    alertType: {
      type: String,
      enum: ['high_risk', 'risk_change', 'temperature', 'delayed_inspection', 'missing_data', 'update'],
      default: 'update',
    },
    severity: {
      type: String,
      enum: ['info', 'warning', 'critical'],
      default: 'info',
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    // Direct routing so AI/auto alerts land on the respected inspector's panel
    targetInspector: { type: String, default: '', trim: true, index: true },
    targetRole: {
      type: String,
      enum: ['all', 'inspector', 'admin'],
      default: 'inspector',
      index: true,
    },
    isRead: { type: Boolean, default: false },
    resolved: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Alert', alertSchema);
