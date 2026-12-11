const mongoose = require('mongoose');

const BudgetSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'monthly',
    },
    monthlyBudgetUsd: {
      type: Number,
      required: [true, 'monthlyBudgetUsd is required'],
      // Defence in depth behind validateBudget: finite number > 0 (any
      // positive value, matching the middleware exactly — no separate min).
      validate: {
        validator: (value) => typeof value === 'number' && Number.isFinite(value) && value > 0,
        message: 'monthlyBudgetUsd must be a finite number greater than 0',
      },
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Budget', BudgetSchema);
