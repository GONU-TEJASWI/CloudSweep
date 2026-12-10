/**
 * Compute expiry status dynamically.
 * Rule: resource expired when expiryDate not null and
 * start-of-day (UTC) of expiryDate < start-of-day (UTC) of today.
 */
function startOfDayUTC(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function isExpired(expiryDate, now = new Date()) {
  if (!expiryDate) return false;
  return startOfDayUTC(expiryDate).getTime() < startOfDayUTC(now).getTime();
}

function withComputedExpiry(doc) {
  if (!doc) return doc;
  const plain = doc.toObject ? doc.toObject() : { ...doc };
  return {
    ...plain,
    isExpired: isExpired(plain.expiryDate),
  };
}

module.exports = {
  startOfDayUTC,
  isExpired,
  withComputedExpiry,
};
