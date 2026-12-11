const Budget = require('../models/Budget');
const Resource = require('../models/Resource');
const { calculateBudgetStatus } = require('../utils/budgetStatus');
const { handleControllerError } = require('../middleware/errorHandler');

async function totalSpendUsd() {
  const resources = await Resource.find();
  return resources.reduce((sum, r) => sum + (Number(r.cost) || 0), 0);
}

const budgetController = {
  // GET /api/budget — HTTP 200 even when unconfigured.
  async getBudget(req, res) {
    try {
      const [budgetDoc, spend] = await Promise.all([
        Budget.findOne({ key: 'monthly' }),
        totalSpendUsd(),
      ]);
      const monthlyBudgetUsd = budgetDoc ? budgetDoc.monthlyBudgetUsd : null;
      res.json(calculateBudgetStatus(monthlyBudgetUsd, spend));
    } catch (err) {
      handleControllerError(res, err, 'Failed to fetch budget');
    }
  },

  // PUT /api/budget — upsert the singleton, then recalculate from live data.
  async updateBudget(req, res) {
    try {
      const { monthlyBudgetUsd } = req.body;
      await Budget.findOneAndUpdate(
        { key: 'monthly' },
        { $set: { monthlyBudgetUsd } },
        { upsert: true, new: true, runValidators: true }
      );
      const spend = await totalSpendUsd();
      res.json(calculateBudgetStatus(monthlyBudgetUsd, spend));
    } catch (err) {
      handleControllerError(res, err, 'Failed to update budget');
    }
  },
};

module.exports = budgetController;
