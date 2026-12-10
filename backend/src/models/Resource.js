const mongoose = require('mongoose');

const ResourceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'name is required'],
      trim: true,
      maxlength: 120,
    },
    owner: {
      type: String,
      required: [true, 'owner is required'],
      trim: true,
      maxlength: 120,
    },
    environment: {
      type: String,
      required: [true, 'environment is required'],
      enum: ['dev', 'staging', 'prod'],
    },
    cost: {
      type: Number,
      required: [true, 'cost is required'],
      min: 0,
    },
    expiryDate: {
      type: Date,
      required: false,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Resource', ResourceSchema);
