const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  startOfDayUTC,
  getDaysRemaining,
  getExpiryStatus,
  isExpired,
  withComputedExpiry,
  EXPIRING_SOON_WINDOW_DAYS,
} = require('./expiry');

// Fixed "today" for determinism: 2026-12-11 (mid-afternoon UTC).
const NOW = new Date('2026-12-11T15:04:05.000Z');
const at = (iso) => new Date(iso);

// --- getDaysRemaining / getExpiryStatus / isExpired ---------------------------

test('no expiry date -> days null, active, not expired', () => {
  for (const value of [null, undefined]) {
    assert.equal(getDaysRemaining(value, NOW), null);
    assert.equal(getExpiryStatus(value, NOW), 'active');
    assert.equal(isExpired(value, NOW), false);
  }
});

test('invalid date -> days null, active, not expired', () => {
  for (const value of ['not-a-date', new Date('garbage')]) {
    assert.equal(getDaysRemaining(value, NOW), null);
    assert.equal(getExpiryStatus(value, NOW), 'active');
    assert.equal(isExpired(value, NOW), false);
  }
});

test('yesterday -> -1, expired', () => {
  assert.equal(getDaysRemaining(at('2026-12-10T12:00:00Z'), NOW), -1);
  assert.equal(getExpiryStatus(at('2026-12-10T12:00:00Z'), NOW), 'expired');
  assert.equal(isExpired(at('2026-12-10T12:00:00Z'), NOW), true);
});

test('long-past date -> exact negative count', () => {
  // 2026-11-11 is exactly 30 UTC days before 2026-12-11.
  assert.equal(getDaysRemaining(at('2026-11-11T00:00:00Z'), NOW), -30);
  assert.equal(getExpiryStatus(at('2026-11-11T00:00:00Z'), NOW), 'expired');
});

test('today at both ends of the UTC day -> 0, expiring-soon, not expired', () => {
  assert.equal(getDaysRemaining(at('2026-12-11T00:00:00Z'), NOW), 0);
  assert.equal(getExpiryStatus(at('2026-12-11T00:00:00Z'), NOW), 'expiring-soon');
  assert.equal(isExpired(at('2026-12-11T00:00:00Z'), NOW), false);

  assert.equal(getDaysRemaining(at('2026-12-11T23:59:59Z'), NOW), 0);
  assert.equal(getExpiryStatus(at('2026-12-11T23:59:59Z'), NOW), 'expiring-soon');
  assert.equal(isExpired(at('2026-12-11T23:59:59Z'), NOW), false);
});

test('tomorrow -> 1, expiring-soon', () => {
  assert.equal(getDaysRemaining(at('2026-12-12T09:00:00Z'), NOW), 1);
  assert.equal(getExpiryStatus(at('2026-12-12T09:00:00Z'), NOW), 'expiring-soon');
});

test('+7 days -> expiring-soon (inclusive boundary)', () => {
  assert.equal(EXPIRING_SOON_WINDOW_DAYS, 7);
  assert.equal(getDaysRemaining(at('2026-12-18T12:00:00Z'), NOW), 7);
  assert.equal(getExpiryStatus(at('2026-12-18T12:00:00Z'), NOW), 'expiring-soon');
});

test('+8 days -> active', () => {
  assert.equal(getDaysRemaining(at('2026-12-19T12:00:00Z'), NOW), 8);
  assert.equal(getExpiryStatus(at('2026-12-19T12:00:00Z'), NOW), 'active');
  assert.equal(isExpired(at('2026-12-19T12:00:00Z'), NOW), false);
});

test('month/year boundary: 2026-12-30 -> 2027-01-06 is 7 days', () => {
  const now = at('2026-12-30T10:00:00Z');
  assert.equal(getDaysRemaining(at('2027-01-06T10:00:00Z'), now), 7);
  assert.equal(getExpiryStatus(at('2027-01-06T10:00:00Z'), now), 'expiring-soon');
});

test('leap boundary: 2028-02-28 -> 2028-03-06 is 7 days (across Feb 29)', () => {
  const now = at('2028-02-28T10:00:00Z');
  assert.equal(getDaysRemaining(at('2028-03-06T10:00:00Z'), now), 7);
  assert.equal(getExpiryStatus(at('2028-03-06T10:00:00Z'), now), 'expiring-soon');
  assert.equal(getDaysRemaining(at('2028-03-07T10:00:00Z'), now), 8);
  assert.equal(getExpiryStatus(at('2028-03-07T10:00:00Z'), now), 'active');
});

// --- startOfDayUTC ------------------------------------------------------------

test('startOfDayUTC zeroes the UTC time-of-day', () => {
  assert.equal(
    startOfDayUTC(at('2026-12-11T23:59:59Z')).toISOString(),
    '2026-12-11T00:00:00.000Z'
  );
});

// --- withComputedExpiry -------------------------------------------------------

test('withComputedExpiry preserves fields and adds the three computed fields', () => {
  const out = withComputedExpiry(
    { _id: 'x1', name: 'API', cost: 42, expiryDate: at('2026-12-14T00:00:00Z') },
    NOW
  );
  assert.equal(out._id, 'x1');
  assert.equal(out.name, 'API');
  assert.equal(out.cost, 42);
  assert.equal(out.isExpired, false);
  assert.equal(out.expiryStatus, 'expiring-soon');
  assert.equal(out.daysRemaining, 3);
});

test('withComputedExpiry: no expiry date -> active, daysRemaining null', () => {
  const out = withComputedExpiry({ _id: 'x2', expiryDate: null }, NOW);
  assert.equal(out.isExpired, false);
  assert.equal(out.expiryStatus, 'active');
  assert.equal(out.daysRemaining, null);
});

test('withComputedExpiry: works with Mongoose-like toObject() docs', () => {
  const doc = {
    _id: 'x3',
    expiryDate: at('2026-12-01T00:00:00Z'),
    toObject() {
      return { _id: this._id, expiryDate: this.expiryDate };
    },
  };
  const out = withComputedExpiry(doc, NOW);
  assert.equal(out._id, 'x3');
  assert.equal(out.isExpired, true);
  assert.equal(out.expiryStatus, 'expired');
  assert.equal(out.daysRemaining, -10);
});

test('withComputedExpiry: null passes through unchanged', () => {
  assert.equal(withComputedExpiry(null, NOW), null);
  assert.equal(withComputedExpiry(undefined, NOW), undefined);
});
