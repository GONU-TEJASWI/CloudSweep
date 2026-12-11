const { test } = require('node:test');
const assert = require('node:assert/strict');

const { calculateBudgetStatus } = require('./budgetStatus');

test('unconfigured budget -> configured false, null budget-derived values, spend still reported', () => {
  for (const missing of [null, undefined]) {
    const status = calculateBudgetStatus(missing, 420.5);
    assert.equal(status.configured, false);
    assert.equal(status.monthlyBudgetUsd, null);
    assert.equal(status.totalMonthlySpendUsd, 420.5);
    assert.equal(status.remainingBudgetUsd, null);
    assert.equal(status.percentageUsed, null);
    assert.equal(status.excessAmountUsd, null);
    assert.equal(status.status, 'unconfigured');
  }
});

test('invalid budget values (0, negative, NaN, Infinity, string) treated as unconfigured', () => {
  for (const bad of [0, -10, NaN, Infinity, '500']) {
    const status = calculateBudgetStatus(bad, 100);
    assert.equal(status.configured, false, String(bad));
    assert.equal(status.status, 'unconfigured');
  }
});

test('zero spend -> under-budget, 0% used, full budget remaining', () => {
  const status = calculateBudgetStatus(1000, 0);
  assert.equal(status.configured, true);
  assert.equal(status.status, 'under-budget');
  assert.equal(status.percentageUsed, 0);
  assert.equal(status.remainingBudgetUsd, 1000);
  assert.equal(status.excessAmountUsd, 0);
});

test('79.99% used -> under-budget (just below warning)', () => {
  const status = calculateBudgetStatus(10000, 7999);
  assert.equal(status.percentageUsed, 79.99);
  assert.equal(status.status, 'under-budget');
  assert.equal(status.remainingBudgetUsd, 2001);
});

test('exactly 80% used -> warning', () => {
  const status = calculateBudgetStatus(1000, 800);
  assert.equal(status.percentageUsed, 80);
  assert.equal(status.status, 'warning');
  assert.equal(status.remainingBudgetUsd, 200);
  assert.equal(status.excessAmountUsd, 0);
});

test('99.99% used -> warning (just below exceeded)', () => {
  const status = calculateBudgetStatus(10000, 9999);
  assert.equal(status.percentageUsed, 99.99);
  assert.equal(status.status, 'warning');
});

test('exactly 100% used -> exceeded, zero remaining, zero excess', () => {
  const status = calculateBudgetStatus(500, 500);
  assert.equal(status.percentageUsed, 100);
  assert.equal(status.status, 'exceeded');
  assert.equal(status.remainingBudgetUsd, 0);
  assert.equal(status.excessAmountUsd, 0);
});

test('above 100% -> exceeded with correct excess and negative remaining', () => {
  const status = calculateBudgetStatus(500, 625.5);
  assert.equal(status.status, 'exceeded');
  assert.equal(status.percentageUsed, 125.1);
  assert.equal(status.remainingBudgetUsd, -125.5);
  assert.equal(status.excessAmountUsd, 125.5);
});

test('currency values round to two decimals', () => {
  const status = calculateBudgetStatus(100.005, 33.333);
  assert.equal(status.monthlyBudgetUsd, 100.01);
  assert.equal(status.totalMonthlySpendUsd, 33.33);
});

test('displayed percentage never crosses a threshold the status has not crossed', () => {
  // 79.996% raw -> under-budget, displayed floored at 79.99 (not 80).
  const under = calculateBudgetStatus(100000, 79996);
  assert.equal(under.status, 'under-budget');
  assert.equal(under.percentageUsed, 79.99);
  // 99.999% raw -> warning, displayed 99.99 (not 100).
  const warn = calculateBudgetStatus(100000, 99999);
  assert.equal(warn.status, 'warning');
  assert.equal(warn.percentageUsed, 99.99);
});
