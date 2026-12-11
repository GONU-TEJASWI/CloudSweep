const Activity = require('../models/Activity');
const { handleControllerError } = require('../middleware/errorHandler');

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toPlain(doc) {
  if (!doc) return doc;
  return doc.toObject ? doc.toObject() : { ...doc };
}

const activityController = {
  // GET /api/activities — newest first, bounded pagination.
  async list(req, res) {
    try {
      const { action, resourceName, page, limit } =
        req.activityQuery || { page: 1, limit: 10 };

      const filter = {};
      if (action) filter.action = action;
      if (resourceName) {
        filter.resourceName = { $regex: escapeRegExp(resourceName), $options: 'i' };
      }

      const skip = (page - 1) * limit;
      const [docs, total] = await Promise.all([
        Activity.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Activity.countDocuments(filter),
      ]);

      res.json({
        activities: docs.map(toPlain),
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      });
    } catch (err) {
      handleControllerError(res, err, 'Failed to fetch activities');
    }
  },
};

module.exports = activityController;
