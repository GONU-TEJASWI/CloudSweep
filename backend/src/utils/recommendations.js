/**
 * Smart Cost Recommendation Engine.
 *
 * Rule-based only: uses expiry date, environment, owner, and monthly cost.
 * There is no utilisation, billing, tag, or account data, so recommendations
 * are advisory — they never claim a resource is idle or automatically
 * deletable, and production resources are never acted on automatically.
 *
 * Exactly one recommendation is produced per resource, by precedence:
 *   1. expired-resource          (expired dev/staging, High, full savings)
 *   2. expired-production-review (expired prod, Medium, $0 savings)
 *   3. high-cost-non-production  (dev/staging >= $250/mo, Medium, $0)
 *   4. watchlist-non-production  (dev/staging $100..$249.99/mo, Low, $0)
 * Precedence guarantees savings are never double-counted, and production
 * resources never contribute to potential savings.
 */

const { isExpired, getExpiryStatus, getDaysRemaining } = require('./expiry');

const HIGH_COST_THRESHOLD_USD = 250;
const WATCHLIST_THRESHOLD_USD = 100;

const PRIORITY_ORDER = { High: 0, Medium: 1, Low: 2 };

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function toPlain(resource) {
  if (!resource) return {};
  return resource.toObject ? resource.toObject() : { ...resource };
}

function baseRecommendation(resource, now) {
  const plain = toPlain(resource);
  return {
    resourceId: plain._id != null ? String(plain._id) : null,
    resourceName: plain.name || 'Unnamed resource',
    owner: plain.owner || 'Unassigned',
    environment: plain.environment || null,
    monthlyCostUsd: roundMoney(plain.cost),
    // Internal: classification uses the RAW cost so $249.996 (displayed as
    // $250.00) is not treated as meeting the $250 threshold. Stripped before
    // recommendations are returned to clients.
    _rawCost: Number(plain.cost) || 0,
    expiryStatus: plain.expiryStatus || getExpiryStatus(plain.expiryDate, now),
    expiryDate: plain.expiryDate || null,
    daysRemaining:
      plain.daysRemaining !== undefined && plain.daysRemaining !== null
        ? plain.daysRemaining
        : getDaysRemaining(plain.expiryDate, now),
  };
}

function buildRecommendations(resources = [], now = new Date()) {
  const recommendations = [];

  for (const resource of resources) {
    const { _rawCost, ...base } = baseRecommendation(resource, now);
    const expired = isExpired(base.expiryDate, now);
    const isProd = base.environment === 'prod';
    const isNonProd = base.environment === 'dev' || base.environment === 'staging';
    // Classify on the RAW cost; base.monthlyCostUsd (rounded) is display money.
    const cost = _rawCost;

    if (expired && isNonProd) {
      recommendations.push({
        ...base,
        priority: 'High',
        category: 'expired-resource',
        reason: 'This resource is past its expiry date.',
        suggestedAction:
          'Confirm with the owner whether it is still required; if not, remove it manually through the existing protected resource flow.',
        potentialMonthlySavingsUsd: roundMoney(cost),
        potentialAnnualSavingsUsd: roundMoney(cost * 12),
      });
      continue;
    }

    if (expired && isProd) {
      recommendations.push({
        ...base,
        priority: 'Medium',
        category: 'expired-production-review',
        reason: 'This production resource is past its expiry date.',
        suggestedAction:
          'Manual production review by the responsible owner/team before any change.',
        potentialMonthlySavingsUsd: 0,
        potentialAnnualSavingsUsd: 0,
      });
      continue;
    }

    if (!expired && isNonProd && cost >= HIGH_COST_THRESHOLD_USD) {
      recommendations.push({
        ...base,
        priority: 'Medium',
        category: 'high-cost-non-production',
        reason: `Monthly cost of $${cost.toFixed(2)} meets or exceeds the $${HIGH_COST_THRESHOLD_USD}/month high-cost threshold for non-production resources.`,
        suggestedAction:
          'Review ownership, necessity, and sizing, and whether it can be turned off outside working periods.',
        potentialMonthlySavingsUsd: 0,
        potentialAnnualSavingsUsd: 0,
      });
      continue;
    }

    if (!expired && isNonProd && cost >= WATCHLIST_THRESHOLD_USD) {
      recommendations.push({
        ...base,
        priority: 'Low',
        category: 'watchlist-non-production',
        reason: `Monthly cost of $${cost.toFixed(2)} is on the watchlist (>= $${WATCHLIST_THRESHOLD_USD}/month, below the $${HIGH_COST_THRESHOLD_USD} high-cost threshold).`,
        suggestedAction: 'Monitor cost and review if it grows.',
        potentialMonthlySavingsUsd: 0,
        potentialAnnualSavingsUsd: 0,
      });
    }
  }

  recommendations.sort((a, b) => {
    const byPriority = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (byPriority !== 0) return byPriority;
    if (b.potentialMonthlySavingsUsd !== a.potentialMonthlySavingsUsd) {
      return b.potentialMonthlySavingsUsd - a.potentialMonthlySavingsUsd;
    }
    if (b.monthlyCostUsd !== a.monthlyCostUsd) return b.monthlyCostUsd - a.monthlyCostUsd;
    return String(a.resourceName).localeCompare(String(b.resourceName));
  });

  return recommendations;
}

function summarizeRecommendations(recommendations = []) {
  const byPriority = { High: 0, Medium: 0, Low: 0 };
  let monthly = 0;
  let annual = 0;
  for (const rec of recommendations) {
    if (Object.prototype.hasOwnProperty.call(byPriority, rec.priority)) {
      byPriority[rec.priority] += 1;
    }
    monthly += Number(rec.potentialMonthlySavingsUsd) || 0;
    annual += Number(rec.potentialAnnualSavingsUsd) || 0;
  }
  return {
    total: recommendations.length,
    byPriority,
    potentialMonthlySavingsUsd: roundMoney(monthly),
    potentialAnnualSavingsUsd: roundMoney(annual),
    highCostThresholdUsd: HIGH_COST_THRESHOLD_USD,
    watchlistThresholdUsd: WATCHLIST_THRESHOLD_USD,
  };
}

module.exports = {
  HIGH_COST_THRESHOLD_USD,
  WATCHLIST_THRESHOLD_USD,
  buildRecommendations,
  summarizeRecommendations,
};
