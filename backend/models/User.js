const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: '' },
    organization: { type: String, trim: true, default: '' },
    role: {
      type: String,
      enum: ['admin', 'inspector'],
      default: 'inspector',
    },
    region: { type: String, default: 'All India', trim: true },
    language: { type: String, enum: ['en', 'te'], default: 'en' },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true }
);

userSchema.methods.setPassword = async function (plain) {
  this.passwordHash = await bcrypt.hash(plain, 10);
};

userSchema.methods.checkPassword = async function (plain) {
  return bcrypt.compare(plain, this.passwordHash);
};

userSchema.methods.toSafeJSON = function () {
  return {
    id: this._id,
    username: this.username,
    fullName: this.fullName,
    email: this.email,
    organization: this.organization,
    role: this.role,
    region: this.region || 'All India',
    language: this.language,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('User', userSchema);
