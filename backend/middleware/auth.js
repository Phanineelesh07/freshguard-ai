const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { normalizeRegion } = require('../utils/regions');

function signToken(user, activeRegion) {
  const region = normalizeRegion(activeRegion) || normalizeRegion(user.region) || 'All India';
  return jwt.sign(
    { id: user._id, role: user.role, region },
    process.env.JWT_SECRET || 'freshguard-dev-secret-change-me',
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

async function protect(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'freshguard-dev-secret-change-me');
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ error: 'User no longer exists.' });
    }
    req.user = user;
    req.activeRegion = normalizeRegion(decoded.region) || normalizeRegion(user.region) || 'All India';
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission for this action.' });
    }
    next();
  };
}

module.exports = { signToken, protect, allowRoles };
