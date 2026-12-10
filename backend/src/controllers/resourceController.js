const Resource = require('../models/Resource');
const { withComputedExpiry, isExpired } = require('../utils/expiry');

const resourceController = {
  // GET /api/resources
  async list(req, res) {
    try {
      const { environment, owner } = req.query;
      const filter = {};
      if (environment) filter.environment = environment;
      if (owner) filter.owner = owner;

      const resources = await Resource.find(filter).sort({ createdAt: -1 });
      const data = resources.map(withComputedExpiry);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch resources' });
    }
  },

  // POST /api/resources
  async create(req, res) {
    try {
      const { name, owner, environment, cost, expiryDate } = req.body;
      const resource = new Resource({
        name: String(name).trim(),
        owner: String(owner).trim(),
        environment,
        cost: Number(cost),
        expiryDate: expiryDate ? new Date(expiryDate) : null,
      });
      const saved = await resource.save();
      res.status(201).json(withComputedExpiry(saved));
    } catch (err) {
      if (err.name === 'ValidationError') {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: 'Failed to create resource' });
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
      if (err.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid resource ID' });
      }
      res.status(500).json({ error: 'Failed to fetch resource' });
    }
  },

  // PUT /api/resources/:id
  async update(req, res) {
    try {
      const { name, owner, environment, cost, expiryDate } = req.body;
      const update = {};
      if (name !== undefined) update.name = String(name).trim();
      if (owner !== undefined) update.owner = String(owner).trim();
      if (environment !== undefined) update.environment = environment;
      if (cost !== undefined) update.cost = Number(cost);
      if (expiryDate !== undefined) update.expiryDate = expiryDate ? new Date(expiryDate) : null;

      const resource = await Resource.findByIdAndUpdate(
        req.params.id,
        update,
        { new: true, runValidators: true }
      );
      if (!resource) {
        return res.status(404).json({ error: 'Resource not found' });
      }
      res.json(withComputedExpiry(resource));
    } catch (err) {
      if (err.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid resource ID' });
      }
      if (err.name === 'ValidationError') {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: 'Failed to update resource' });
    }
  },

  // DELETE /api/resources/:id
  async remove(req, res) {
    try {
      const resource = await Resource.findById(req.params.id);
      if (!resource) {
        return res.status(404).json({ error: 'Resource not found' });
      }

      // Production deletion confirmation handled by middleware before this
      await resource.deleteOne();
      res.json({ message: 'Resource deleted' });
    } catch (err) {
      if (err.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid resource ID' });
      }
      res.status(500).json({ error: 'Failed to delete resource' });
    }
  },

  // GET /api/expired-resources
  async expired(req, res) {
    try {
      const resources = await Resource.find().sort({ createdAt: -1 });
      const data = resources
        .filter((r) => isExpired(r.expiryDate))
        .map(withComputedExpiry);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch expired resources' });
    }
  },

  // GET /api/costs/grouped-by-owner
  async groupedCosts(req, res) {
    try {
      const { owner } = req.query;
      const filter = owner ? { owner } : {};
      const resources = await Resource.find(filter);

      const grouped = resources.reduce((acc, r) => {
        const o = r.owner;
        const cost = r.cost || 0;
        const expired = isExpired(r.expiryDate);
        if (!acc[o]) {
          acc[o] = { owner: o, active: 0, expired: 0, total: 0 };
        }
        if (expired) {
          acc[o].expired += cost;
        } else {
          acc[o].active += cost;
        }
        acc[o].total += cost;
        return acc;
      }, {});

      res.json(Object.values(grouped));
    } catch (err) {
      res.status(500).json({ error: 'Failed to compute grouped costs' });
    }
  },

  // GET /api/health
  health(req, res) {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  },
};

module.exports = resourceController;
