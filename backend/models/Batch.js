const mongoose = require('mongoose');

const batchSchema = new mongoose.Schema(
  {
    batchCode: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    productName: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, required: true },
    quantityKg: { type: Number, required: true, min: 0.1 },
    // supplierName, pricePerKg, and notes stay private (hidden from public QR passport)
    supplierName: { type: String, required: true, trim: true, maxlength: 120 },
    sourceLocation: { type: String, required: true, trim: true, maxlength: 160 },
    region: { type: String, default: 'Andhra Pradesh', trim: true, index: true },
    collectionTime: { type: Date, required: true },
    storageStartTime: { type: Date, required: true },
    currentTemperature: { type: Number, default: null },
    storageType: { type: String, required: true },
    transportCondition: { type: String, required: true },
    transportDelayHours: { type: Number, default: 0, min: 0 },
    handlingCondition: { type: String, enum: ['Good', 'Fair', 'Poor'], required: true },
    expectedDelivery: { type: Date, default: null },
    pricePerKg: { type: Number, default: null, min: 0 },
    notes: { type: String, default: '', maxlength: 1000 },
    status: {
      type: String,
      enum: ['In Storage', 'In Transit', 'Delivered', 'Sold', 'Rejected'],
      default: 'In Storage',
    },
    riskScore: { type: Number, default: 0 },
    riskCategory: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
      default: 'Low',
    },
    isDemo: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

batchSchema.virtual('isActive').get(function () {
  return !['Delivered', 'Sold', 'Rejected'].includes(this.status);
});

module.exports = mongoose.model('Batch', batchSchema);
