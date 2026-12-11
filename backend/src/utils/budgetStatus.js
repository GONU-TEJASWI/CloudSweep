/**
 * Monthly budget status calculation.
 *
 * Threshold decisions use the unrounded percentage; currency values are
 * rounded to two decimals for display. An unconfigured budget returns null
 * budget-derived values rather than misleading zeroes.
 */

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function calculateBudgetStatus(monthlyBudgetUsd, totalMonthlySpendUsd) {
  const spend = roundMoney(totalMonthlySpendUsd);

  if (
    monthlyBudgetUsd === null ||
    monthlyBudgetUsd === undefined ||
    typeof monthlyBudgetUsd !== 'number' ||
    !Number.isFinite(monthlyBudgetUsd) ||
    monthlyBudgetUsd <= 0
  ) {
    return {
      configured: false,
      monthlyBudgetUsd: null,
      totalMonthlySpendUsd: spend,
      remainingBudgetUsd: null,
      percentageUsed: null,
      excessAmountUsd: null,
      status: 'unconfigured',
    };
  }

  const budget = roundMoney(monthlyBudgetUsd);
  const percentageUsed = (spend / monthlyBudgetUsd) * 100;
  const remaining = roundMoney(budget - spend);
  const excess = spend > budget ? roundMoney(spend - budget) : 0;

  let status;
  if (percentageUsed >= 100) status = 'exceeded';
  else if (percentageUsed >= 80) status = 'warning';
  else status = 'under-budget';

  return {
    configured: true,
    monthlyBudgetUsd: budget,
    totalMonthlySpendUsd: spend,
    remainingBudgetUsd: remaining,
    // Floored (with a tiny epsilon for float error) so the displayed
    // percentage never crosses a threshold the status has not crossed:
    // 79.996% displays 79.99 (under-budget), never a misleading 80%.
    percentageUsed: Math.floor((percentageUsed + 1e-9) * 100) / 100,
    excessAmountUsd: excess,
    status,
  };
}

module.exports = { calculateBudgetStatus };
