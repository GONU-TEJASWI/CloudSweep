const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// --- In-memory fake Activity collection with real filter/sort/page semantics -

const store = []; // plain docs, insertion order = oldest..newest
let seq = 0;

const Activity = require('../models/Activity');

function matchesFilter(doc, filter) {
  for (const [key, cond] of Object.entries(filter)) {
    if (cond && typeof cond === 'object' && '$regex' in cond) {
      const re = new RegExp(cond.$regex, cond.$options || '');
      if (!re.test(String(doc[key]))) return false;
    } else if (String(doc[key]) !== String(cond)) {
      return false;
    }
  }
  return true;
}

Activity.find = (filter = {}) => {
  let result = store.filter((d) => matchesFilter(d, filter));
  const query = {
    sort(spec) {
      if (spec && spec.createdAt === -1) {
        result = [...result].sort((a, b) => b.createdAt - a.createdAt || b._seq - a._seq);
      }
      return query;
    },
    skip(n) {
      result = result.slice(n);
      return query;
    },
    limit(n) {
      result = result.slice(0, n);
      return query;
    },
    then(resolve, reject) {
      return Promise.resolve(result.map((d) => ({ ...d }))).then(resolve, reject);
    },
  };
  return query;
};

Activity.countDocuments = async (filter = {}) =>
  store.filter((d) => matchesFilter(d, filter)).length;

const controller = require('./activityController');
const validateActivityQuery = require('../middleware/validateActivityQuery');

function mockRes() {
  return {
    statusCode: 200,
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

// Run the real query-validation middleware, then the controller.
async function list(query) {
  const req = { query };
  const res = mockRes();
  let nextCalled = false;
  validateActivityQuery(req, res, () => {
    nextCalled = true;
  });
  if (!nextCalled) return { res, rejected: true };
  await controller.list(req, res);
  return { res, rejected: false };
}

function seed(overrides = {}) {
  seq += 1;
  const doc = {
    _seq: seq,
    action: 'created',
    resourceId: `r${seq}`,
    resourceName: 'API',
    environment: 'dev',
    before: null,
    after: null,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)),
    updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)),
    ...overrides,
  };
  store.push(doc);
  return doc;
}

beforeEach(() => {
  store.length = 0;
  seq = 0;
});

test('newest first ordering with default page/limit (1/10)', async () => {
  seed({ resourceName: 'First' });
  seed({ resourceName: 'Second' });
  seed({ resourceName: 'Third' });
  const { res } = await list({});
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    res.body.activities.map((a) => a.resourceName),
    ['Third', 'Second', 'First'],
  );
  assert.equal(res.body.page, 1);
  assert.equal(res.body.limit, 10);
  assert.equal(res.body.total, 3);
  assert.equal(res.body.totalPages, 1);
});

test('action filter matches exactly', async () => {
  seed({ action: 'created', resourceName: 'A' });
  seed({ action: 'deleted', resourceName: 'B' });
  seed({ action: 'updated', resourceName: 'C' });
  const { res } = await list({ action: 'deleted' });
  assert.equal(res.body.total, 1);
  assert.equal(res.body.activities[0].resourceName, 'B');
});

test('resourceName filter is case-insensitive substring', async () => {
  seed({ resourceName: 'Production API' });
  seed({ resourceName: 'dev cache' });
  const { res } = await list({ resourceName: 'api' });
  assert.equal(res.body.total, 1);
  assert.equal(res.body.activities[0].resourceName, 'Production API');
});

test('resourceName filter escapes regex metacharacters (no injection, literal match)', async () => {
  seed({ resourceName: 'a+b (test) [x].* ' });
  seed({ resourceName: 'anything' });
  const { res } = await list({ resourceName: 'a+b (test)' });
  assert.equal(res.body.total, 1);
  assert.equal(res.body.activities[0].resourceName, 'a+b (test) [x].* ');
});

test('pagination: page/limit slicing with correct total and totalPages', async () => {
  for (let i = 1; i <= 7; i += 1) seed({ resourceName: `R${i}` });
  const page2 = await list({ page: '2', limit: '3' });
  assert.equal(page2.res.body.page, 2);
  assert.equal(page2.res.body.limit, 3);
  assert.equal(page2.res.body.total, 7);
  assert.equal(page2.res.body.totalPages, 3);
  assert.deepEqual(
    page2.res.body.activities.map((a) => a.resourceName),
    ['R4', 'R3', 'R2'],
  );
  const page3 = await list({ page: '3', limit: '3' });
  assert.deepEqual(
    page3.res.body.activities.map((a) => a.resourceName),
    ['R1'],
  );
});

test('limit is capped at 100', async () => {
  const { res } = await list({ limit: '500' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.limit, 100);
});

test('invalid action/page/limit values -> 400 with single error shape', async () => {
  for (const query of [{ action: 'hacked' }, { action: ['created'] }, { page: '0' }, { page: '-1' }, { page: '1.5' }, { page: 'abc' }, { limit: '0' }, { limit: 'x' }]) {
    const { res, rejected } = await list(query);
    assert.equal(rejected, true, JSON.stringify(query));
    assert.equal(res.statusCode, 400);
    assert.equal(typeof res.body.error, 'string');
  }
});

test('array/object page/limit/resourceName params are rejected', async () => {
  for (const query of [{ page: ['1', '2'] }, { limit: ['10'] }, { resourceName: ['api'] }, { resourceName: { $ne: 'x' } }]) {
    const { res, rejected } = await list(query);
    assert.equal(rejected, true, JSON.stringify(query));
    assert.equal(res.statusCode, 400);
  }
});

test('huge page is rejected (bounded skip) but page 10000 is allowed', async () => {
  const huge = await list({ page: '99999999999999999999' });
  assert.equal(huge.rejected, true);
  assert.equal(huge.res.statusCode, 400);
  const maxPage = await list({ page: '10000' });
  assert.equal(maxPage.rejected, false);
  assert.equal(maxPage.res.statusCode, 200);
});

test('whitespace-only resourceName behaves as no name filter', async () => {
  seed({ resourceName: 'API' });
  const { res } = await list({ resourceName: '   ' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.total, 1);
});

test('over-long resourceName -> 400', async () => {
  const { res, rejected } = await list({ resourceName: 'x'.repeat(121) });
  assert.equal(rejected, true);
  assert.equal(res.statusCode, 400);
});

test('empty result set -> activities [], total 0, totalPages 0', async () => {
  const { res } = await list({ action: 'deleted' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.activities, []);
  assert.equal(res.body.total, 0);
  assert.equal(res.body.totalPages, 0);
});
