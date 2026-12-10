const { test } = require('node:test');
const assert = require('node:assert/strict');

const { redact, logError } = require('./logger');

const SECRET_URI =
  'mongodb+srv://svcuser:s3cr3tpass@cluster0.example.net/db?retryWrites=true';
const SECRET_VALUES = ['svcuser', 's3cr3tpass'];

function assertNoSecrets(text, label) {
  for (const secret of SECRET_VALUES) {
    assert.equal(
      String(text).includes(secret),
      false,
      `${label}: secret "${secret}" must not survive redaction`
    );
  }
}

test('redact: scrubs credentials from a MongoDB URI string', () => {
  const out = redact(`connect failed: ${SECRET_URI}`);
  assertNoSecrets(out, 'uri string');
  assert.match(out, /mongodb\+srv:\/\/\[REDACTED\]@/);
});

test('redact: scrubs bare user:pass@ credentials', () => {
  const out = redact('auth failed for svcuser:s3cr3tpass@host');
  assertNoSecrets(out, 'bare credentials');
});

test('redact: masks sensitive object keys at any depth', () => {
  const out = redact({
    user: 'svcuser',
    password: 's3cr3tpass',
    nested: { token: 'abc123', apiKey: 'xyz', note: 'ok' },
    list: [{ authorization: 'Bearer abc' }],
  });
  assert.equal(out.password, '[REDACTED]');
  assert.equal(out.nested.token, '[REDACTED]');
  assert.equal(out.nested.apiKey, '[REDACTED]');
  assert.equal(out.list[0].authorization, '[REDACTED]');
  assert.equal(out.nested.note, 'ok');
  // A bare username under a non-sensitive key is a label, not a credential;
  // what must never survive are the password/token values themselves.
  assert.equal(JSON.stringify(out).includes('s3cr3tpass'), false);
  assert.equal(JSON.stringify(out).includes('abc123'), false);
});

test('redact: masks mongo uri / connection string keys', () => {
  const out = redact({ mongoUri: SECRET_URI, connectionString: SECRET_URI });
  assert.equal(out.mongoUri, '[REDACTED]');
  assert.equal(out.connectionString, '[REDACTED]');
});

test('redact: Error objects expose only redacted name/message/stack', () => {
  const err = new Error(`failed to connect to ${SECRET_URI}`);
  const out = redact(err);
  assert.equal(out.name, 'Error');
  assertNoSecrets(out.message, 'error message');
  assertNoSecrets(out.stack, 'error stack');
});

test('redact: handles circular structures without throwing', () => {
  const obj = { a: 1 };
  obj.self = obj;
  const out = redact(obj);
  assert.equal(out.a, 1);
  assert.equal(out.self, '[circular]');
});

test('redact: passes through primitives unchanged', () => {
  assert.equal(redact(null), null);
  assert.equal(redact(42), 42);
  assert.equal(redact('hello'), 'hello');
});

test('logError: logs context + redacted error, never secrets', () => {
  const originalError = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args);
  try {
    logError('startup', new Error(`cannot connect ${SECRET_URI}`));
  } finally {
    console.error = originalError;
  }
  assert.equal(lines.length, 1);
  const logged = JSON.stringify(lines[0]);
  assertNoSecrets(logged, 'logError output');
  assert.match(logged, /startup/);
});
