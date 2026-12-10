const allowedEnvironments = ['dev', 'staging', 'prod'];

const MAX_TEXT_LENGTH = 120;

// --- Field validators -------------------------------------------------------
// Each returns an error message string, or null when the value is acceptable.
// Types are checked strictly: values are never coerced (no String()/Number()
// on user input), so null, numbers-as-strings, objects and arrays are rejected.

function validateTextField(value, field, { required }) {
  if (value === undefined) {
    return required ? `${field} is required` : null;
  }
  if (value === null) {
    return required ? `${field} is required` : `${field} cannot be null`;
  }
  if (typeof value !== 'string') {
    return `${field} must be a string`;
  }
  if (value.trim() === '') {
    return required ? `${field} is required` : `${field} cannot be empty`;
  }
  if (value.trim().length > MAX_TEXT_LENGTH) {
    return `${field} must be at most ${MAX_TEXT_LENGTH} characters`;
  }
  return null;
}

function validateEnvironmentField(value, { required }) {
  if (value === undefined) {
    return required ? 'environment is required' : null;
  }
  if (value === null) {
    return required ? 'environment is required' : 'environment cannot be null';
  }
  if (typeof value !== 'string' || !allowedEnvironments.includes(value)) {
    return 'environment must be one of: dev, staging, prod';
  }
  return null;
}

function validateCostField(value, { required }) {
  if (value === undefined) {
    return required ? 'cost is required' : null;
  }
  if (value === null) {
    return required ? 'cost is required' : 'cost cannot be null';
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 'cost must be a number >= 0';
  }
  return null;
}

function validateExpiryDateField(value) {
  // Optional: undefined / null / '' all mean "no expiry" (PUT null clears it).
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return 'expiryDate must be a valid date';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'expiryDate must be a valid date' : null;
}

function collect(errors, message) {
  if (message) errors.push(message);
}

function fail(res, errors) {
  // Single consistent error shape for the whole API.
  res.status(400).json({ error: errors.join('; ') });
}

function isPlainBody(value) {
  return value === undefined || (value !== null && typeof value === 'object' && !Array.isArray(value));
}

// Validate create request body
exports.validateCreate = (req, res, next) => {
  const body = req.body || {};
  if (!isPlainBody(req.body)) {
    return fail(res, ['Request body must be a JSON object']);
  }

  const errors = [];
  collect(errors, validateTextField(body.name, 'name', { required: true }));
  collect(errors, validateTextField(body.owner, 'owner', { required: true }));
  collect(errors, validateEnvironmentField(body.environment, { required: true }));
  collect(errors, validateCostField(body.cost, { required: true }));
  collect(errors, validateExpiryDateField(body.expiryDate));

  if (errors.length > 0) return fail(res, errors);
  next();
};

// Validate update request body (all fields optional; undefined = unchanged,
// null is rejected for name/owner/environment/cost, but expiryDate:null clears)
exports.validateUpdate = (req, res, next) => {
  const body = req.body || {};
  if (!isPlainBody(req.body)) {
    return fail(res, ['Request body must be a JSON object']);
  }

  const errors = [];
  collect(errors, validateTextField(body.name, 'name', { required: false }));
  collect(errors, validateTextField(body.owner, 'owner', { required: false }));
  collect(errors, validateEnvironmentField(body.environment, { required: false }));
  collect(errors, validateCostField(body.cost, { required: false }));
  collect(errors, validateExpiryDateField(body.expiryDate));

  if (errors.length > 0) return fail(res, errors);
  next();
};

// Validate query parameters. Values must be plain strings: repeated params
// (?owner=a&owner=b) arrive as arrays and bracket syntax (?owner[$ne]=x)
// arrives as objects — both are rejected before they can reach a Mongo filter.
exports.validateQuery = (req, res, next) => {
  const { environment, owner } = req.query || {};
  const errors = [];

  if (environment !== undefined && environment !== null && environment !== '') {
    if (typeof environment !== 'string' || !allowedEnvironments.includes(environment)) {
      errors.push('environment must be one of: dev, staging, prod');
    }
  } else if (environment !== undefined && typeof environment !== 'string') {
    errors.push('environment must be one of: dev, staging, prod');
  }

  if (owner !== undefined && typeof owner !== 'string') {
    errors.push('owner must be a string');
  }

  if (errors.length > 0) return fail(res, errors);
  next();
};
