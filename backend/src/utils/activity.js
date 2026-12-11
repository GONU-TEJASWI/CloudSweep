const Activity = require('../models/Activity');

/**
 * Activity helpers.
 *
 * Snapshots are allow-listed to safe resource fields only. These helpers
 * never accept or store request headers, bodies, credentials, connection
 * strings, or arbitrary payloads — controllers pass Mongoose resource
 * documents (before/after) and nothing else.
 */

const SNAPSHOT_FIELDS = ['_id', 'name', 'owner', 'environment', 'cost', 'expiryDate', 'createdAt', 'updatedAt'];

function toActivitySnapshot(resource) {
  if (!resource) return null;
  const plain = resource.toObject ? resource.toObject() : { ...resource };
  const snapshot = {};
  for (const field of SNAPSHOT_FIELDS) {
    if (plain[field] !== undefined) snapshot[field] = plain[field];
  }
  if (snapshot._id != null) snapshot._id = String(snapshot._id);
  return snapshot;
}

function buildActivityRecord(action, before, after) {
  const beforeSnapshot = before ? toActivitySnapshot(before) : null;
  const afterSnapshot = after ? toActivitySnapshot(after) : null;
  // Identity comes from the after snapshot for create/update, from the
  // before snapshot for delete (the resource no longer exists).
  const source = afterSnapshot || beforeSnapshot;
  if (!source) return null;
  return {
    action,
    resourceId: source._id != null ? String(source._id) : '',
    resourceName: source.name || 'Unnamed resource',
    environment: source.environment,
    before: beforeSnapshot,
    after: afterSnapshot,
  };
}

async function recordActivity(action, before, after) {
  const record = buildActivityRecord(action, before, after);
  if (!record) return null;
  // Throws on failure so controllers can log/flag explicitly; the completed
  // resource operation is never rolled back because logging failed.
  return Activity.create(record);
}

module.exports = {
  SNAPSHOT_FIELDS,
  toActivitySnapshot,
  buildActivityRecord,
  recordActivity,
};
