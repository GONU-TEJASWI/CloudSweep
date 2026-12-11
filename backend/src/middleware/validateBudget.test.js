const { test } = require('node:test');
const assert = require('node:assert/strict');

const validateBudget = require('./validateBudget');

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

function invoke(body) {
  const res = mockRes();
  let nextCalled = false;
  validateBudget({ body }, res, () => {
    nextCalled = true;
  });
  return { res, nextCalled };
}

test('valid positive number passes', () => {
  for (const value of [1, 0.01, 250, 9999.99, 0.001]) {
    const { nextCalled } = invoke({ monthlyBudgetUsd: value });
    assert.equal(nextCalled, true, String(value));
  }
});

test('missing field is rejected', () => {
  const { res, nextCalled } = invoke({});
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /monthlyBudgetUsd is required/);
});

test('null is rejected (not coerced)', () => {
  const { res, nextCalled } = invoke({ monthlyBudgetUsd: null });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
});

test('string number is rejected (no coercion)', () => {
  const { res, nextCalled } = invoke({ monthlyBudgetUsd: '500' });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /must be a number/);
});

test('boolean, array, and object values are rejected', () => {
  for (const value of [true, [500], { amount: 500 }]) {
    const { res, nextCalled } = invoke({ monthlyBudgetUsd: value });
    assert.equal(nextCalled, false, JSON.stringify(value));
    assert.equal(res.statusCode, 400);
  }
});

test('zero and negative values are rejected', () => {
  for (const value of [0, -1, -0.5]) {
    const { res, nextCalled } = invoke({ monthlyBudgetUsd: value });
    assert.equal(nextCalled, false, String(value));
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /greater than 0/);
  }
});

test('NaN and Infinity are rejected', () => {
  for (const value of [NaN, Infinity, -Infinity]) {
    const { res, nextCalled } = invoke({ monthlyBudgetUsd: value });
    assert.equal(nextCalled, false, String(value));
    assert.equal(res.statusCode, 400);
  }
});

test('non-object bodies are rejected', () => {
  for (const body of [null, undefined, '500', 500, [500]]) {
    const { res, nextCalled } = invoke(body);
    assert.equal(nextCalled, false, JSON.stringify(body));
    assert.equal(res.statusCode, 400);
  }
});
