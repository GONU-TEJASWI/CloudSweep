/**
 * Compute expiry status dynamically.
 *
 * Rule (UTC calendar days): resource expired when expiryDate is a valid date
 * and start-of-day (UTC) of expiryDate < start-of-day (UTC) of today.
 * Days remaining is the whole-day difference between those start-of-day
 * values: < 0 expired, 0..EXPIRING_SOON_WINDOW_DAYS expiring soon,
 * > window (or no/invalid expiry date) active.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRING_SOON_WINDOW_DAYS = 7;

function startOfDayUTC(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function getDaysRemaining(expiryDate, now = new Date()) {
  if (!expiryDate) return null;
  const expiry = startOfDayUTC(expiryDate);
  if (Number.isNaN(expiry.getTime())) return null;
  const today = startOfDayUTC(now);
  if (Number.isNaN(today.getTime())) return null;
  return Math.round((expiry.getTime() - today.getTime()) / DAY_MS);
}

function getExpiryStatus(expiryDate, now = new Date()) {
  const days = getDaysRemaining(expiryDate, now);
  if (days === null) return 'active';
  if (days < 0) return 'expired';
  if (days <= EXPIRING_SOON_WINDOW_DAYS) return 'expiring-soon';
  return 'active';
}

function isExpired(expiryDate, now = new Date()) {
  const days = getDaysRemaining(expiryDate, now);
  return days !== null && days < 0;
}

function withComputedExpiry(doc, now = new Date()) {
  if (!doc) return doc;
  const plain = doc.toObject ? doc.toObject() : { ...doc };
  return {
    ...plain,
    isExpired: isExpired(plain.expiryDate, now),
    expiryStatus: getExpiryStatus(plain.expiryDate, now),
    daysRemaining: getDaysRemaining(plain.expiryDate, now),
  };
}

module.exports = {
  startOfDayUTC,
  getDaysRemaining,
  getExpiryStatus,
  isExpired,
  withComputedExpiry,
  EXPIRING_SOON_WINDOW_DAYS,
  DAY_MS,
};
