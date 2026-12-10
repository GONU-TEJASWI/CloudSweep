const Resource = require('../models/Resource');
const { handleControllerError } = require('./errorHandler');

/**
 * Fast pre-flight for production deletion.
 *
 * Returns early 404 / 400 / 403 for the common cases. This check is NOT
 * trusted for safety: the controller re-derives confirmation from the header
 * and enforces it with a single atomic conditional delete
 * (`environment: { $ne: 'prod' }` when unconfirmed), so an environment flip
 * racing this middleware still cannot delete an unconfirmed prod record.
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
    handleControllerError(res, err, 'Failed to check resource');
  }
}

module.exports = productionDeleteConfirmation;
