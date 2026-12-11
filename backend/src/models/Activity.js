const mongoose = require('mongoose');

/**
 * Operational activity history for resource mutations.
 *
 * This is operational history only — NOT an authenticated or tamper-proof
 * audit trail. The application has no authentication, so records cannot
 * identify a trustworthy actor. Snapshots are allow-listed resource fields
 * only (see utils/activity.js); no request bodies, headers, credentials, or
 * connection strings are ever stored. Records live in their own collection,
 * so history survives after the resource itself is deleted.
 */
const ActivitySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      required: [true, 'action is required'],
      enum: ['created', 'updated', 'deleted'],
    },
    resourceId: {
      type: String,
      required: [true, 'resourceId is required'],
      index: true,
    },
    resourceName: {
      type: String,
      required: [true, 'resourceName is required'],
      trim: true,
      maxlength: 120,
    },
    environment: {
      type: String,
      required: [true, 'environment is required'],
      enum: ['dev', 'staging', 'prod'],
    },
    before: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    after: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

ActivitySchema.index({ createdAt: -1 });
ActivitySchema.index({ action: 1, createdAt: -1 });

module.exports = mongoose.model('Activity', ActivitySchema);
