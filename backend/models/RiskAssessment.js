const mongoose = require('mongoose');

const factorSchema = new mongoose.Schema(
  {
    key: String,
    label: String,
    points: Number,
    maxPoints: Number,
    detail: String,
  },
  { _id: false }
);

const riskAssessmentSchema = new mongoose.Schema(
  {
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
    batchCode: { type: String, required: true },
    score: { type: Number, required: true },
    category: { type: String, enum: ['Low', 'Medium', 'High', 'Critical'], required: true },
    priority: { type: String, required: true },
    factors: [factorSchema],
    recommendations: [String],
    explanation: { type: String, default: '' },
    engineVersion: { type: String, default: 'rule-baseline-1.0' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('RiskAssessment', riskAssessmentSchema);
