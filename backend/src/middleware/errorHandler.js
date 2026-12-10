const { logError } = require('../utils/logger');

/**
 * Shared JSON error handling for the whole API.
 *
 * Every client-facing error uses the single shape `{ error: "message" }`.
 * Server-side details are logged (redacted) via `logError`; `err.message`
 * is never sent to clients verbatim.
 */

function notFound(req, res) {
  res.status(404).json({ error: 'Route not found' });
}

function errorHandler(err, req, res, next) {
  // Malformed JSON rejected by express.json()
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON' });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  logError('unhandled', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Internal server error' });
}

/**
 * Map a caught controller/middleware error to a safe JSON response.
 * - CastError           -> 400 'Invalid resource ID'
 * - ValidationError     -> 400 cleaned field messages, '; '-joined (never raw err.message)
 * - anything else       -> logged, generic 500 using `fallback`
 */
function handleControllerError(res, err, fallback) {
  if (err && err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid resource ID' });
  }

  if (err && err.name === 'ValidationError' && err.errors) {
    const messages = Object.values(err.errors)
      .map((e) => (e && e.message ? String(e.message) : null))
      .filter(Boolean);
    return res.status(400).json({
      error: messages.length > 0 ? messages.join('; ') : 'Validation failed',
    });
  }

  logError(fallback || 'error', err);
  res.status(500).json({ error: fallback || 'Internal server error' });
}

module.exports = { notFound, errorHandler, handleControllerError };
