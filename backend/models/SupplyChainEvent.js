const mongoose = require('mongoose');

const supplyChainEventSchema = new mongoose.Schema(
  {
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
    batchCode: { type: String, required: true, index: true },
    stage: {
      type: String,
      enum: ['Fisherman / Farm', 'Collection Centre', 'Cold Storage', 'Distributor', 'Retailer'],
      required: true,
    },
    location: { type: String, required: true, trim: true, maxlength: 160 },
    responsible: { type: String, default: '', trim: true, maxlength: 120 },
    notes: { type: String, default: '', maxlength: 255 },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SupplyChainEvent', supplyChainEventSchema);
