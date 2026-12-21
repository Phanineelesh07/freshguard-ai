const mongoose = require('mongoose');

const inspectionSchema = new mongoose.Schema(
  {
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
    batchCode: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ['Pending', 'In Progress', 'Completed'],
      default: 'Pending',
    },
    inspector: { type: String, default: '', trim: true, maxlength: 120 },
    inspectorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    outcome: {
      type: String,
      enum: ['', 'Accepted', 'Accepted with conditions', 'Needs lab testing', 'Rejected'],
      default: '',
    },
    rejectedKg: { type: Number, default: 0, min: 0 },
    notes: { type: String, default: '', maxlength: 1000 },
    // SLA / delay deadline assigned automatically by risk level or manually by Admin
    targetDelayHours: { type: Number, default: null, min: 0.25 },
    dueAt: { type: Date, default: null },
    assignedByAdmin: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Inspection', inspectionSchema);
