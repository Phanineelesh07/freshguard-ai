const mongoose = require('mongoose');

const temperatureRecordSchema = new mongoose.Schema(
  {
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
    batchCode: { type: String, required: true, index: true },
    temperatureC: { type: Number, required: true },
    recordedAt: { type: Date, required: true, default: Date.now },
    source: { type: String, enum: ['manual', 'sensor', 'simulated'], default: 'manual' },
    deviceId: { type: String, default: '' },
    note: { type: String, default: '', maxlength: 255 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('TemperatureRecord', temperatureRecordSchema);
