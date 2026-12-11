const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  HIGH_COST_THRESHOLD_USD,
  WATCHLIST_THRESHOLD_USD,
  buildRecommendations,
  summarizeRecommendations,
} = require('./recommendations');

// Fixed clock for determinism (same convention as expiry.test.js).
const NOW = new Date('2026-12-11T15:04:05.000Z');
const at = (iso) => new Date(iso);

function resource(overrides = {}) {
  return {
    _id: 'r1',
    name: 'API',
    owner: 'team-a',
    environment: 'dev',
    cost: 10,
    expiryDate: null,
    ...overrides,
  };
}

test('thresholds are the confirmed $250 high-cost / $100 watchlist', () => {
  assert.equal(HIGH_COST_THRESHOLD_USD, 250);
  assert.equal(WATCHLIST_THRESHOLD_USD, 100);
});

test('empty input -> no recommendations, zeroed summary', () => {
  assert.deepEqual(buildRecommendations([], NOW), []);
  assert.deepEqual(buildRecommendations(undefined, NOW), []);
  const summary = summarizeRecommendations([]);
  assert.equal(summary.total, 0);
  assert.deepEqual(summary.byPriority, { High: 0, Medium: 0, Low: 0 });
  assert.equal(summary.potentialMonthlySavingsUsd, 0);
  assert.equal(summary.potentialAnnualSavingsUsd, 0);
});

test('expired dev resource -> High cleanup review, full monthly cost saved, annualised x12', () => {
  const recs = buildRecommendations(
    [resource({ environment: 'dev', cost: 120, expiryDate: at('2026-12-01T00:00:00Z') })],
    NOW,
  );
  assert.equal(recs.length, 1);
  assert.equal(recs[0].priority, 'High');
  assert.equal(recs[0].category, 'expired-resource');
  assert.equal(recs[0].potentialMonthlySavingsUsd, 120);
  assert.equal(recs[0].potentialAnnualSavingsUsd, 1440);
  assert.equal(recs[0].expiryStatus, 'expired');
  assert.equal(recs[0].daysRemaining, -10);
});

test('expired staging resource -> savings recommendation (non-prod includes staging)', () => {
  const recs = buildRecommendations(
    [resource({ environment: 'staging', cost: 45.5, expiryDate: at('2026-12-10T00:00:00Z') })],
    NOW,
  );
  assert.equal(recs.length, 1);
  assert.equal(recs[0].category, 'expired-resource');
  assert.equal(recs[0].potentialMonthlySavingsUsd, 45.5);
  assert.equal(recs[0].potentialAnnualSavingsUsd, 546);
});

test('expired prod resource -> manual review only, zero savings, excluded from totals', () => {
  const recs = buildRecommendations(
    [resource({ environment: 'prod', cost: 900, expiryDate: at('2026-11-01T00:00:00Z') })],
    NOW,
  );
  assert.equal(recs.length, 1);
  assert.equal(recs[0].priority, 'Medium');
  assert.equal(recs[0].category, 'expired-production-review');
  assert.equal(recs[0].potentialMonthlySavingsUsd, 0);
  assert.equal(recs[0].potentialAnnualSavingsUsd, 0);
  const summary = summarizeRecommendations(recs);
  assert.equal(summary.potentialMonthlySavingsUsd, 0);
  assert.equal(summary.potentialAnnualSavingsUsd, 0);
  assert.equal(summary.byPriority.Medium, 1);
});

test('$249.99 dev -> watchlist; $250.00 dev -> high-cost (boundary)', () => {
  const below = buildRecommendations([resource({ cost: 249.99, expiryDate: null })], NOW);
  assert.equal(below.length, 1);
  assert.equal(below[0].category, 'watchlist-non-production');
  assert.equal(below[0].priority, 'Low');

  const atThreshold = buildRecommendations([resource({ cost: 250, expiryDate: null })], NOW);
  assert.equal(atThreshold.length, 1);
  assert.equal(atThreshold[0].category, 'high-cost-non-production');
  assert.equal(atThreshold[0].priority, 'Medium');
  assert.equal(atThreshold[0].potentialMonthlySavingsUsd, 0);
});

test('$99.99 dev -> no recommendation; $100.00 dev -> watchlist (boundary)', () => {
  assert.equal(buildRecommendations([resource({ cost: 99.99 })], NOW).length, 0);
  const recs = buildRecommendations([resource({ cost: 100 })], NOW);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].category, 'watchlist-non-production');
});

test('sub-cent costs classify on the RAW cost, not the rounded display value', () => {
  // $249.996 displays as $250.00 but is below the $250 threshold raw.
  const below = buildRecommendations([resource({ cost: 249.996 })], NOW);
  assert.equal(below.length, 1);
  assert.equal(below[0].category, 'watchlist-non-production');
  assert.equal(below[0].monthlyCostUsd, 250);
  // $99.996 displays as $100.00 but is below the watchlist threshold raw.
  assert.deepEqual(buildRecommendations([resource({ cost: 99.996 })], NOW), []);
  // Returned recommendations never leak the internal raw-cost field.
  assert.equal(below[0]._rawCost, undefined);
});

test('$1,000 prod active resource is NOT flagged by the non-production cost rule', () => {
  const recs = buildRecommendations(
    [resource({ environment: 'prod', cost: 1000, expiryDate: null })],
    NOW,
  );
  assert.deepEqual(recs, []);
});

test('expired high-cost dev gets exactly ONE recommendation (no double-counting)', () => {
  const recs = buildRecommendations(
    [resource({ _id: 'dup', environment: 'dev', cost: 600, expiryDate: at('2026-12-01T00:00:00Z') })],
    NOW,
  );
  assert.equal(recs.length, 1);
  assert.equal(recs[0].category, 'expired-resource');
  assert.equal(recs[0].potentialMonthlySavingsUsd, 600);
  const summary = summarizeRecommendations(recs);
  assert.equal(summary.total, 1);
  assert.equal(summary.potentialMonthlySavingsUsd, 600);
  assert.equal(summary.potentialAnnualSavingsUsd, 7200);
});

test('expiring-soon high-cost dev still gets high-cost review (not expired yet)', () => {
  const recs = buildRecommendations(
    [resource({ environment: 'staging', cost: 300, expiryDate: at('2026-12-15T00:00:00Z') })],
    NOW,
  );
  assert.equal(recs.length, 1);
  assert.equal(recs[0].category, 'high-cost-non-production');
  assert.equal(recs[0].expiryStatus, 'expiring-soon');
  assert.equal(recs[0].daysRemaining, 4);
});

test('no expiry date + cheap cost -> no recommendation', () => {
  assert.deepEqual(buildRecommendations([resource({ cost: 5, expiryDate: null })], NOW), []);
});

test('sorting: High before Medium before Low, then savings desc, cost desc, name', () => {
  const recs = buildRecommendations(
    [
      resource({ _id: 'low', name: 'Watch', environment: 'dev', cost: 150 }),
      resource({ _id: 'med-prod', name: 'ProdExp', environment: 'prod', cost: 900, expiryDate: at('2026-12-01T00:00:00Z') }),
      resource({ _id: 'high-b', name: 'Bravo', environment: 'dev', cost: 100, expiryDate: at('2026-12-01T00:00:00Z') }),
      resource({ _id: 'high-a', name: 'Alpha', environment: 'dev', cost: 200, expiryDate: at('2026-12-01T00:00:00Z') }),
      resource({ _id: 'med-cost', name: 'Pricey', environment: 'staging', cost: 800 }),
    ],
    NOW,
  );
  // Within Medium both savings are $0, so monthly cost desc decides:
  // $900 expired-prod review sorts before $800 high-cost staging.
  assert.deepEqual(
    recs.map((r) => r.resourceId),
    ['high-a', 'high-b', 'med-prod', 'med-cost', 'low'],
  );
});

test('summary totals aggregate only expired non-prod savings', () => {
  const recs = buildRecommendations(
    [
      resource({ _id: 'a', environment: 'dev', cost: 100, expiryDate: at('2026-12-01T00:00:00Z') }),
      resource({ _id: 'b', environment: 'staging', cost: 50, expiryDate: at('2026-12-01T00:00:00Z') }),
      resource({ _id: 'c', environment: 'prod', cost: 9999, expiryDate: at('2026-12-01T00:00:00Z') }),
      resource({ _id: 'd', environment: 'dev', cost: 500 }),
    ],
    NOW,
  );
  const summary = summarizeRecommendations(recs);
  assert.equal(summary.total, 4);
  assert.deepEqual(summary.byPriority, { High: 2, Medium: 2, Low: 0 });
  assert.equal(summary.potentialMonthlySavingsUsd, 150);
  assert.equal(summary.potentialAnnualSavingsUsd, 1800);
});

test('recommendation carries identity, cost, reason, action, and expiry fields', () => {
  const recs = buildRecommendations(
    [
      resource({
        _id: 'x9',
        name: 'Legacy VM',
        owner: 'platform',
        environment: 'dev',
        cost: 73.25,
        expiryDate: at('2026-12-05T00:00:00Z'),
      }),
    ],
    NOW,
  );
  const rec = recs[0];
  assert.equal(rec.resourceId, 'x9');
  assert.equal(rec.resourceName, 'Legacy VM');
  assert.equal(rec.owner, 'platform');
  assert.equal(rec.environment, 'dev');
  assert.equal(rec.monthlyCostUsd, 73.25);
  assert.match(rec.reason, /expiry/);
  assert.match(rec.suggestedAction, /owner/);
  assert.equal(rec.daysRemaining, -6);
});

test('works with Mongoose-like toObject() documents', () => {
  const doc = {
    _id: 'm1',
    name: 'DB',
    owner: 'data',
    environment: 'staging',
    cost: 260,
    expiryDate: null,
    toObject() {
      return {
        _id: this._id,
        name: this.name,
        owner: this.owner,
        environment: this.environment,
        cost: this.cost,
        expiryDate: this.expiryDate,
      };
    },
  };
  const recs = buildRecommendations([doc], NOW);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].category, 'high-cost-non-production');
  assert.equal(recs[0].resourceName, 'DB');
});
