const Resource = require('../models/Resource');
const { withComputedExpiry, isExpired } = require('../utils/expiry');
const {
  buildRecommendations,
  summarizeRecommendations,
  HIGH_COST_THRESHOLD_USD,
} = require('../utils/recommendations');
const { handleControllerError } = require('../middleware/errorHandler');
const { recordActivity } = require('../utils/activity');
const { logError } = require('../utils/logger');

const PROD_DELETE_CONFIRMATION_MESSAGE =
  'Production resource deletion requires confirmation. Include header X-Confirm-Delete: true';
const CONCURRENT_MODIFICATION_MESSAGE = 'Resource was modified concurrently; please retry';

// Record activity AFTER a successful mutation. A persistence failure never
// rolls back the completed operation: it is logged (redacted) and flagged
// via `activityRecorded: false` so the dashboard can warn the user.
// Returns true when recorded, false when persistence failed.
async function tryRecordActivity(action, before, after) {
  try {
    await recordActivity(action, before, after);
    return true;
  } catch (err) {
    logError('activity', err);
    return false;
  }
}

const resourceController = {
  // GET /api/resources
  async list(req, res) {
    try {
      const { environment, owner } = req.query;
      const filter = {};
      // Defence in depth behind validateQuery: only plain strings may filter.
      if (typeof environment === 'string' && environment !== '') filter.environment = environment;
      if (typeof owner === 'string' && owner !== '') filter.owner = owner;

      const resources = await Resource.find(filter).sort({ createdAt: -1 });
      // Arrow wrapper: bare `.map(withComputedExpiry)` would pass (index, array)
      // into withComputedExpiry's optional `now` parameter.
      const data = resources.map((r) => withComputedExpiry(r));
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Failed to fetch resources');
    }
  },

  // POST /api/resources
  async create(req, res) {
    try {
      const { name, owner, environment, cost, expiryDate } = req.body;
      // Values are already type-validated by middleware; no coercion here.
      const resource = new Resource({
        name: name.trim(),
        owner: owner.trim(),
        environment,
        cost,
        expiryDate: expiryDate ? new Date(expiryDate) : null,
      });
      const saved = await resource.save();
      const recorded = await tryRecordActivity('created', null, saved);
      const body = withComputedExpiry(saved);
      if (!recorded) body.activityRecorded = false;
      res.status(201).json(body);
    } catch (err) {
      handleControllerError(res, err, 'Failed to create resource');
    }
  },

  // GET /api/resources/:id
  async show(req, res) {
    try {
      const resource = await Resource.findById(req.params.id);
      if (!resource) {
        return res.status(404).json({ error: 'Resource not found' });
      }
      res.json(withComputedExpiry(resource));
    } catch (err) {
      handleControllerError(res, err, 'Failed to fetch resource');
    }
  },

  // PUT /api/resources/:id
  async update(req, res) {
    try {
      const { name, owner, environment, cost, expiryDate } = req.body;
      const update = {};
      if (name !== undefined) update.name = name.trim();
      if (owner !== undefined) update.owner = owner.trim();
      if (environment !== undefined) update.environment = environment;
      if (cost !== undefined) update.cost = cost;
      if (expiryDate !== undefined) update.expiryDate = expiryDate ? new Date(expiryDate) : null;

      const existing = await Resource.findById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Resource not found' });
      }

      // Never allow a production record to be re-labelled out of prod:
      // that is how the prod-delete confirmation used to be bypassed.
      if (
        existing.environment === 'prod' &&
        update.environment !== undefined &&
        update.environment !== 'prod'
      ) {
        return res
          .status(403)
          .json({ error: 'Cannot change the environment of a production resource' });
      }

      // Conditional write: only applies if the environment is still what we
      // read, so a concurrent environment change cannot be overwritten.
      const resource = await Resource.findOneAndUpdate(
        { _id: req.params.id, environment: existing.environment },
        { $set: update },
        { new: true, runValidators: true }
      );

      if (!resource) {
        const current = await Resource.findById(req.params.id);
        if (!current) {
          return res.status(404).json({ error: 'Resource not found' });
        }
        return res.status(409).json({ error: CONCURRENT_MODIFICATION_MESSAGE });
      }
      const recorded = await tryRecordActivity('updated', existing, resource);
      const body = withComputedExpiry(resource);
      if (!recorded) body.activityRecorded = false;
      res.json(body);
    } catch (err) {
      handleControllerError(res, err, 'Failed to update resource');
    }
  },

  // DELETE /api/resources/:id
  async remove(req, res) {
    try {
      const confirmed = req.headers['x-confirm-delete'] === 'true';

      // One atomic conditional delete. Without explicit confirmation the
      // filter excludes production records entirely — a prod document can
      // never match, so it is never deleted (and never needs restoring).
      const filter = confirmed
        ? { _id: req.params.id }
        : { _id: req.params.id, environment: { $ne: 'prod' } };

      const deleted = await Resource.findOneAndDelete(filter);
      if (deleted) {
        const recorded = await tryRecordActivity('deleted', deleted, null);
        const body = { message: 'Resource deleted' };
        if (!recorded) body.activityRecorded = false;
        return res.json(body);
      }

      // Nothing matched: distinguish missing vs protected vs raced.
      const current = await Resource.findById(req.params.id);
      if (!current) {
        return res.status(404).json({ error: 'Resource not found' });
      }
      if (!confirmed && current.environment === 'prod') {
        return res.status(403).json({ error: PROD_DELETE_CONFIRMATION_MESSAGE });
      }
      return res.status(409).json({ error: CONCURRENT_MODIFICATION_MESSAGE });
    } catch (err) {
      handleControllerError(res, err, 'Failed to delete resource');
    }
  },

  // GET /api/expired-resources
  async expired(req, res) {
    try {
      const resources = await Resource.find().sort({ createdAt: -1 });
      const data = resources
        .filter((r) => isExpired(r.expiryDate))
        .map((r) => withComputedExpiry(r));
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Failed to fetch expired resources');
    }
  },

  // GET /api/costs/grouped-by-owner
  async groupedCosts(req, res) {
    try {
      const { owner } = req.query;
      const filter = typeof owner === 'string' && owner !== '' ? { owner } : {};
      const resources = await Resource.find(filter);

      // Map (not a plain object): owners like "__proto__" or "constructor"
      // must aggregate normally instead of corrupting Object.prototype.
      const grouped = new Map();
      for (const r of resources) {
        const o = r.owner;
        const cost = r.cost || 0;
        if (!grouped.has(o)) {
          grouped.set(o, { owner: o, active: 0, expired: 0, total: 0 });
        }
        const entry = grouped.get(o);
        if (isExpired(r.expiryDate)) {
          entry.expired += cost;
        } else {
          entry.active += cost;
        }
        entry.total += cost;
      }

      res.json([...grouped.values()]);
    } catch (err) {
      handleControllerError(res, err, 'Failed to compute grouped costs');
    }
  },

  // GET /api/costs/recommendations
  async recommendations(req, res) {
    try {
      const resources = await Resource.find().sort({ createdAt: -1 });
      const withExpiry = resources.map((r) => withComputedExpiry(r));
      const recommendations = buildRecommendations(withExpiry);
      res.json({
        currency: 'USD',
        generatedAt: new Date().toISOString(),
        highCostThresholdUsd: HIGH_COST_THRESHOLD_USD,
        summary: summarizeRecommendations(recommendations),
        recommendations,
      });
    } catch (err) {
      handleControllerError(res, err, 'Failed to compute cost recommendations');
    }
  },
};

module.exports = resourceController;
