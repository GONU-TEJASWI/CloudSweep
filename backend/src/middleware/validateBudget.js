/**
 * Validate PUT /api/budget bodies.
 *
 * `monthlyBudgetUsd` must be an actual JSON number, finite and > 0.
 * Values are never coerced: strings, null, booleans, arrays, objects,
 * zero, and negatives are all rejected with the API's single
 * `{ error: '...' }` shape.
 */

function isPlainBody(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateBudget(req, res, next) {
  if (!isPlainBody(req.body)) {
    return res.status(400).json({ error: 'Request body must be a JSON object' });
  }

  const { monthlyBudgetUsd } = req.body;

  if (monthlyBudgetUsd === undefined || monthlyBudgetUsd === null) {
    return res.status(400).json({ error: 'monthlyBudgetUsd is required' });
  }
  if (typeof monthlyBudgetUsd !== 'number' || !Number.isFinite(monthlyBudgetUsd)) {
    return res.status(400).json({ error: 'monthlyBudgetUsd must be a number greater than 0' });
  }
  if (monthlyBudgetUsd <= 0) {
    return res.status(400).json({ error: 'monthlyBudgetUsd must be greater than 0' });
  }

  next();
}

module.exports = validateBudget;
