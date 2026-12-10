const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  validateCreate,
  validateUpdate,
  validateQuery,
} = require('./validateResource');

function mockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function invoke(middleware, req) {
  const res = mockRes();
  let nextCalled = false;
  middleware(req, res, () => {
    nextCalled = true;
  });
  return { res, nextCalled };
}

const validCreate = {
  name: 'Production API',
  owner: 'platform',
  environment: 'prod',
  cost: 12.5,
  expiryDate: '2030-01-01',
};

// --- validateCreate ---------------------------------------------------------

test('create: valid payload passes', () => {
  const { nextCalled } = invoke(validateCreate, { body: validCreate });
  assert.equal(nextCalled, true);
});

test('create: null name is rejected (not stored as "null")', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, name: null },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.match(res.body.error, /name is required/);
});

test('create: non-string owner is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, owner: 123 },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /owner must be a string/);
});

test('create: object name is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, name: { $ne: 'x' } },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('create: string cost is rejected (no coercion)', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, cost: '10' },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /cost must be a number >= 0/);
});

test('create: null cost is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, cost: null },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('create: negative cost is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, cost: -1 },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('create: invalid environment is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, environment: 'production' },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /environment must be one of/);
});

test('create: over-long name is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, name: 'x'.repeat(121) },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /at most 120 characters/);
});

test('create: unparseable expiryDate is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, expiryDate: 'not-a-date' },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /expiryDate must be a valid date/);
});

test('create: numeric expiryDate is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, {
    body: { ...validCreate, expiryDate: 12345 },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('create: non-object body is rejected', () => {
  const { res, nextCalled } = invoke(validateCreate, { body: [1, 2, 3] });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('create: expiryDate may be omitted', () => {
  const body = { ...validCreate };
  delete body.expiryDate;
  const { nextCalled } = invoke(validateCreate, { body });
  assert.equal(nextCalled, true);
});

// --- validateUpdate ---------------------------------------------------------

test('update: empty body passes (all fields optional)', () => {
  const { nextCalled } = invoke(validateUpdate, { body: {} });
  assert.equal(nextCalled, true);
});

test('update: null name is rejected', () => {
  const { res, nextCalled } = invoke(validateUpdate, { body: { name: null } });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /name cannot be null/);
});

test('update: null cost is rejected', () => {
  const { res, nextCalled } = invoke(validateUpdate, { body: { cost: null } });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('update: null expiryDate still passes (clears expiry)', () => {
  const { nextCalled } = invoke(validateUpdate, { body: { expiryDate: null } });
  assert.equal(nextCalled, true);
});

test('update: string cost is rejected', () => {
  const { res, nextCalled } = invoke(validateUpdate, { body: { cost: '5' } });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('update: valid partial payload passes', () => {
  const { nextCalled } = invoke(validateUpdate, { body: { cost: 0, name: 'New' } });
  assert.equal(nextCalled, true);
});

// --- validateQuery ----------------------------------------------------------

test('query: no params passes', () => {
  const { nextCalled } = invoke(validateQuery, { query: {} });
  assert.equal(nextCalled, true);
});

test('query: string environment/owner pass', () => {
  const { nextCalled } = invoke(validateQuery, {
    query: { environment: 'prod', owner: 'platform' },
  });
  assert.equal(nextCalled, true);
});

test('query: invalid environment enum is rejected', () => {
  const { res, nextCalled } = invoke(validateQuery, {
    query: { environment: 'banana' },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(Object.keys(res.body), ['error']);
});

test('query: repeated owner param (array) is rejected', () => {
  const { res, nextCalled } = invoke(validateQuery, {
    query: { owner: ['a', 'b'] },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /owner must be a string/);
});

test('query: operator object (?owner[$ne]=x) is rejected', () => {
  const { res, nextCalled } = invoke(validateQuery, {
    query: { owner: { $ne: 'x' } },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('query: operator object environment is rejected', () => {
  const { res, nextCalled } = invoke(validateQuery, {
    query: { environment: { $ne: 'dev' } },
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});
