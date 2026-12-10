const Resource = require('../models/Resource');

/**
 * Middleware to enforce production resource deletion confirmation.
 * If resource environment is 'prod' and header X-Confirm-Delete is not 'true',
 * returns 403 Forbidden.
 */
async function productionDeleteConfirmation(req, res, next) {
  try {
    const resource = await Resource.findById(req.params.id);
    if (!resource) {
      return res.status(404).json({ error: 'Resource not found' });
    }

    if (resource.environment === 'prod') {
      const confirm = req.headers['x-confirm-delete'];
      if (confirm !== 'true') {
        return res.status(403).json({
          error: 'Production resource deletion requires confirmation. Include header X-Confirm-Delete: true',
        });
      }
    }

    next();
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid resource ID' });
    }
    res.status(500).json({ error: 'Failed to check resource' });
  }
}

module.exports = productionDeleteConfirmation;