const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// --- In-memory stubbed Budget/Resource models (same style as
// resourceController.test.js) ----------------------------------------------

const budgetStore = { doc: null }; // null = unconfigured
const resourceStore = []; // [{ cost }]
const calls = { findOneAndUpdate: [] };

const Budget = require('../models/Budget');
const Resource = require('../models/Resource');

Budget.findOne = async () =>
  budgetStore.doc ? { monthlyBudgetUsd: budgetStore.doc.monthlyBudgetUsd } : null;

Budget.findOneAndUpdate = async (filter, update, options) => {
  calls.findOneAndUpdate.push({ filter, update, options });
  budgetStore.doc = { monthlyBudgetUsd: update.$set.monthlyBudgetUsd };
  return { ...budgetStore.doc };
};

Resource.find = async () => resourceStore.map((r) => ({ cost: r.cost }));

const controller = require('./budgetController');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

beforeEach(() => {
  budgetStore.doc = null;
  resourceStore.length = 0;
  calls.findOneAndUpdate = [];
});

test('GET unconfigured -> 200, configured false, null budget values, spend from resources', async () => {
  resourceStore.push({ cost: 100 }, { cost: 50.25 });
  const res = mockRes();
  await controller.getBudget({}, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.configured, false);
  assert.equal(res.body.monthlyBudgetUsd, null);
  assert.equal(res.body.totalMonthlySpendUsd, 150.25);
  assert.equal(res.body.percentageUsed, null);
  assert.equal(res.body.status, 'unconfigured');
});

test('GET configured -> status computed from live resource costs', async () => {
  budgetStore.doc = { monthlyBudgetUsd: 1000 };
  resourceStore.push({ cost: 850 });
  const res = mockRes();
  await controller.getBudget({}, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.configured, true);
  assert.equal(res.body.monthlyBudgetUsd, 1000);
  assert.equal(res.body.percentageUsed, 85);
  assert.equal(res.body.status, 'warning');
  assert.equal(res.body.remainingBudgetUsd, 150);
});

test('PUT creates the singleton when unconfigured and returns recalculated status', async () => {
  resourceStore.push({ cost: 200 });
  const res = mockRes();
  await controller.updateBudget({ body: { monthlyBudgetUsd: 250 } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(calls.findOneAndUpdate.length, 1);
  assert.deepEqual(calls.findOneAndUpdate[0].filter, { key: 'monthly' });
  assert.equal(budgetStore.doc.monthlyBudgetUsd, 250);
  assert.equal(res.body.configured, true);
  assert.equal(res.body.percentageUsed, 80);
  assert.equal(res.body.status, 'warning');
});

test('PUT updates the existing singleton', async () => {
  budgetStore.doc = { monthlyBudgetUsd: 100 };
  resourceStore.push({ cost: 40 });
  const res = mockRes();
  await controller.updateBudget({ body: { monthlyBudgetUsd: 200 } }, res);
  assert.equal(budgetStore.doc.monthlyBudgetUsd, 200);
  assert.equal(res.body.percentageUsed, 20);
  assert.equal(res.body.status, 'under-budget');
});

test('PUT upsert supplies singleton key via filter with upsert validators', async () => {
  resourceStore.push({ cost: 10 });
  const res = mockRes();
  await controller.updateBudget({ body: { monthlyBudgetUsd: 0.001 } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls.findOneAndUpdate[0].filter, { key: 'monthly' });
  assert.deepEqual(calls.findOneAndUpdate[0].update, { $set: { monthlyBudgetUsd: 0.001 } });
  assert.equal(calls.findOneAndUpdate[0].options.upsert, true);
  assert.equal(calls.findOneAndUpdate[0].options.runValidators, true);
  assert.equal(res.body.monthlyBudgetUsd, 0);
});

test('error path -> generic 500 with fallback message, no leaked internals', async () => {
  const original = Budget.findOne;
  Budget.findOne = async () => {
    throw new Error('mongodb://user:secretpass@host/db connection failed');
  };
  try {
    const res = mockRes();
    await controller.getBudget({}, res);
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, 'Failed to fetch budget');
    assert.ok(!String(res.body.error).includes('secretpass'));
  } finally {
    Budget.findOne = original;
  }
});
