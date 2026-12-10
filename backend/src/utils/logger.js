/**
 * Minimal safe error logging.
 *
 * `logError(context, err)` only ever receives a short string context (e.g.
 * 'list', 'startup') and an error object — never request bodies, headers, or
 * the MongoDB URI — so credentials cannot leak through the call signature.
 * Everything written to the console passes through `redact` first as a
 * second line of defence (driver errors can embed connection strings).
 */

const SENSITIVE_KEY =
  /password|passwd|pwd|secret|token|authorization|api[_-]?key|credential|connection[_\s-]*string|mongo.*uri/i;

const MAX_DEPTH = 5;
const MAX_STRING_LENGTH = 500;
const REDACTED = '[REDACTED]';

function scrubString(value) {
  if (typeof value !== 'string') return value;

  let out = value
    // mongodb://user:pass@host / mongodb+srv://user:pass@host
    .replace(/\b(mongodb(?:\+srv)?):\/\/[^\s/@:]+(?::[^\s/@]*)?@/gi, '$1://[REDACTED]@')
    // bare user:pass@ occurrences
    .replace(/[A-Za-z0-9._%+-]+:[^\s/@]+@/g, '[REDACTED]@');

  if (out.length > MAX_STRING_LENGTH) {
    out = `${out.slice(0, MAX_STRING_LENGTH)}…[truncated]`;
  }
  return out;
}

function redact(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') return scrubString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= MAX_DEPTH) return '[truncated]';

  if (value instanceof Error) {
    if (seen.has(value)) return '[circular]';
    seen.add(value);
    const out = {
      name: scrubString(value.name),
      message: scrubString(value.message),
    };
    if (value.stack) out.stack = scrubString(value.stack);
    for (const key of Object.keys(value)) {
      out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redact(value[key], depth + 1, seen);
    }
    return out;
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) return '[circular]';
    seen.add(value);
    return value.map((item) => redact(item, depth + 1, seen));
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return '[circular]';
    seen.add(value);
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redact(val, depth + 1, seen);
    }
    return out;
  }

  return scrubString(String(value));
}

function logError(context, err) {
  const safeContext =
    typeof context === 'string' && context.length > 0 ? context.slice(0, 100) : 'error';

  if (err instanceof Error) {
    console.error({
      context: safeContext,
      name: scrubString(err.name),
      message: scrubString(err.message),
      ...(err.stack ? { stack: scrubString(err.stack) } : {}),
    });
    return;
  }

  console.error({ context: safeContext, error: redact(err) });
}

module.exports = { logError, redact };
