const allowedEnvironments = ['dev', 'staging', 'prod'];

const parseCost = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const parseExpiryDate = (value) => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const isValidEnvironment = (value) => allowedEnvironments.includes(value);

const extractValidationErrors = (errors) => (errors.length > 0 ? errors : null);

// Validate create request body
exports.validateCreate = (req, res, next) => {
  const { name, owner, environment, cost, expiryDate } = req.body || {};
  const errors = [];

  if (!name || String(name).trim() === '') {
    errors.push({ field: 'name', message: 'name is required' });
  }
  if (!owner || String(owner).trim() === '') {
    errors.push({ field: 'owner', message: 'owner is required' });
  }
  if (!isValidEnvironment(environment)) {
    errors.push({
      field: 'environment',
      message: 'environment must be one of: dev, staging, prod',
    });
  }
  if (parseCost(cost) === null) {
    errors.push({ field: 'cost', message: 'cost must be a number >= 0' });
  }
  if (expiryDate !== undefined && expiryDate !== null && expiryDate !== '') {
    if (parseExpiryDate(expiryDate) === null) {
      errors.push({ field: 'expiryDate', message: 'expiryDate must be a valid date' });
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({ errors });
  }
  next();
};

// Validate update request body (all fields optional)
exports.validateUpdate = (req, res, next) => {
  const { name, owner, environment, cost, expiryDate } = req.body || {};
  const errors = [];

  if (name !== undefined && (String(name).trim() === '')) {
    errors.push({ field: 'name', message: 'name cannot be empty' });
  }
  if (owner !== undefined && String(owner).trim() === '') {
    errors.push({ field: 'owner', message: 'owner cannot be empty' });
  }
  if (environment !== undefined && !isValidEnvironment(environment)) {
    errors.push({
      field: 'environment',
      message: 'environment must be one of: dev, staging, prod',
    });
  }
  if (cost !== undefined && parseCost(cost) === null) {
    errors.push({ field: 'cost', message: 'cost must be a number >= 0' });
  }
  if (expiryDate !== undefined && expiryDate !== null && expiryDate !== '') {
    if (parseExpiryDate(expiryDate) === null) {
      errors.push({ field: 'expiryDate', message: 'expiryDate must be a valid date' });
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({ errors });
  }
  next();
};

// Validate query parameters
exports.validateQuery = (req, res, next) => {
  const { environment } = req.query;
  const errors = [];

  if (environment !== undefined && environment !== null && environment !== '') {
    if (!isValidEnvironment(environment)) {
      errors.push({
        field: 'environment',
        message: 'environment must be one of: dev, staging, prod',
      });
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({ errors });
  }
  next();
};
