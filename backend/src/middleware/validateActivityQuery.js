/**
 * Validate GET /api/activities query parameters.
 *
 * Optional `action` (plain enum string), optional `resourceName` (plain
 * string, <= 120 chars after trim), optional `page`/`limit` (positive
 * integer strings; defaults 1/10, max limit 100). Repeated/array params and
 * bracket-operator objects are rejected before they can reach a query.
 */

const ACTIONS = ['created', 'updated', 'deleted'];
const MAX_RESOURCE_NAME_LENGTH = 120;
const MAX_LIMIT = 100;
const MAX_PAGE = 10000;

function positiveInt(value) {
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function validateActivityQuery(req, res, next) {
  const { action, resourceName, page, limit } = req.query || {};
  const errors = [];

  if (action !== undefined) {
    if (typeof action !== 'string' || !ACTIONS.includes(action)) {
      errors.push('action must be one of: created, updated, deleted');
    }
  }

  let cleanedResourceName;
  if (resourceName !== undefined) {
    if (typeof resourceName !== 'string') {
      errors.push('resourceName must be a string');
    } else if (resourceName.trim().length > MAX_RESOURCE_NAME_LENGTH) {
      errors.push(`resourceName must be at most ${MAX_RESOURCE_NAME_LENGTH} characters`);
    } else if (resourceName.trim() !== '') {
      cleanedResourceName = resourceName.trim();
    }
  }

  let parsedPage = 1;
  if (page !== undefined) {
    parsedPage = positiveInt(page);
    if (parsedPage === null) {
      errors.push('page must be a positive integer');
    } else if (parsedPage > MAX_PAGE) {
      // Prevent an astronomical skip() from reaching MongoDB.
      errors.push(`page must be at most ${MAX_PAGE}`);
    }
  }

  let parsedLimit = 10;
  if (limit !== undefined) {
    parsedLimit = positiveInt(limit);
    if (parsedLimit === null) errors.push('limit must be a positive integer');
  }

  if (errors.length > 0) {
    return res.status(400).json({ error: errors.join('; ') });
  }

  req.activityQuery = {
    action: action !== undefined ? action : undefined,
    resourceName: cleanedResourceName,
    page: parsedPage,
    limit: Math.min(parsedLimit, MAX_LIMIT),
  };
  next();
}

module.exports = validateActivityQuery;
