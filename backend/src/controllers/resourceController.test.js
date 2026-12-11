const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// --- In-memory fake Resource model with real filter semantics ---------------

const store = new Map(); // id -> plain doc
const calls = {
  create: 0,
  save: 0,
  insertMany: 0,
  findOneAndDelete: [],
  findOneAndUpdate: [],
};
// Well-formed ObjectId hex that is never seeded: exercises the true 404 path.
// (A malformed id like 'nope' would CastError -> 400 under real Mongoose.)
const ABSENT_ID = '507f1f77bcf86cd799439011';
let onBeforeDelete = null; // hook: mutate store mid-request to simulate races
let onBeforeUpdate = null;

function snapshot(doc) {
  if (!doc) return null;
  return {
    ...doc,
    toObject() {
      const { toObject, ...rest } = this;
      return { ...rest };
    },
  };
}

function matchesFilter(doc, filter) {
  for (const [key, cond] of Object.entries(filter)) {
    if (cond && typeof cond === 'object' && '$ne' in cond) {
      if (doc[key] === cond.$ne) return false;
    } else if (String(doc[key]) !== String(cond)) {
      return false;
    }
  }
  return true;
}

const Resource = require('../models/Resource');

Resource.findById = async (id) => snapshot(store.get(String(id)) || null);

Resource.find = (filter = {}) => ({
  sort: async () => [...store.values()].filter((d) => matchesFilter(d, filter)).map(snapshot),
  then: (resolve, reject) =>
    Promise.resolve(
      [...store.values()].filter((d) => matchesFilter(d, filter)).map(snapshot)
    ).then(resolve, reject),
});

Resource.findOneAndDelete = async (filter) => {
  calls.findOneAndDelete.push(filter);
  if (onBeforeDelete) onBeforeDelete();
  for (const [id, doc] of store) {
    if (matchesFilter(doc, filter)) {
      store.delete(id);
      return snapshot(doc);
    }
  }
  return null;
};

Resource.findOneAndUpdate = async (filter, update, options) => {
  calls.findOneAndUpdate.push({ filter, update, options });
  if (onBeforeUpdate) onBeforeUpdate();
  for (const doc of store.values()) {
    if (matchesFilter(doc, filter)) {
      Object.assign(doc, update.$set);
      return snapshot(doc);
    }
  }
  return null;
};

Resource.create = async () => {
  calls.create += 1;
  throw new Error('Resource.create must never be called by remove/update');
};

// A delete-and-restore could also sneak in via new Resource().save() or
// insertMany — count those too so "never restored" is fully proven.
Resource.prototype.save = async () => {
  calls.save += 1;
  throw new Error('Resource#save must never be called by remove/update');
};
Resource.insertMany = async () => {
  calls.insertMany += 1;
  throw new Error('Resource.insertMany must never be called by remove/update');
};

const controller = require('./resourceController');

// --- Activity recording stubs -----------------------------------------------
// recordActivity persists via Activity.create; stub it so controller tests
// can assert exactly what was (or was not) recorded without MongoDB.
// `activityFailNext` makes the next persistence attempt throw.

const Activity = require('../models/Activity');
const activityRecords = [];
let activityFailNext = false;
Activity.create = async (record) => {
  if (activityFailNext) {
    activityFailNext = false;
    throw new Error('activity store unavailable');
  }
  activityRecords.push(record);
  return record;
};

// --- Helpers ----------------------------------------------------------------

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

function seed(overrides = {}) {
  const doc = {
    _id: 'r1',
    name: 'API',
    owner: 'team-a',
    environment: 'dev',
    cost: 10,
    expiryDate: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
  store.set(String(doc._id), { ...doc });
  return doc;
}

beforeEach(() => {
  store.clear();
  calls.create = 0;
  calls.save = 0;
  calls.insertMany = 0;
  calls.findOneAndDelete = [];
  calls.findOneAndUpdate = [];
  onBeforeDelete = null;
  onBeforeUpdate = null;
  activityRecords.length = 0;
  activityFailNext = false;
});

// --- remove: atomic conditional delete, never delete-and-restore ------------

test('remove: unconfirmed prod delete uses $ne filter, 403, doc untouched, never restored', async () => {
  const prod = seed({ environment: 'prod' });
  const res = mockRes();

  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);

  assert.equal(calls.findOneAndDelete.length, 1);
  assert.deepEqual(calls.findOneAndDelete[0], {
    _id: 'r1',
    environment: { $ne: 'prod' },
  });
  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /X-Confirm-Delete/);
  assert.equal(calls.create, 0);
  assert.equal(calls.save, 0);
  assert.equal(calls.insertMany, 0);
  // The identical record is still there — it was never deleted.
  assert.deepEqual(store.get('r1'), prod);
});

test('remove: record flipped dev->prod mid-request is still not deleted unconfirmed', async () => {
  seed({ environment: 'dev' });
  onBeforeDelete = () => {
    store.get('r1').environment = 'prod'; // concurrent PUT lands first
  };
  const res = mockRes();

  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(store.has('r1'), true);
  assert.equal(store.get('r1').environment, 'prod');
  assert.equal(calls.create, 0);
  assert.equal(calls.save, 0);
  assert.equal(calls.insertMany, 0);
});

test('remove: unconfirmed dev delete succeeds with $ne filter', async () => {
  seed({ environment: 'dev' });
  const res = mockRes();

  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);

  assert.deepEqual(calls.findOneAndDelete[0].environment, { $ne: 'prod' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { message: 'Resource deleted' });
  assert.equal(store.has('r1'), false);
});

test('remove: confirmed prod delete uses {_id} filter only and succeeds', async () => {
  seed({ environment: 'prod' });
  const res = mockRes();

  await controller.remove(
    { params: { id: 'r1' }, headers: { 'x-confirm-delete': 'true' } },
    res
  );

  assert.deepEqual(calls.findOneAndDelete[0], { _id: 'r1' });
  assert.equal(res.statusCode, 200);
  assert.equal(store.has('r1'), false);
});

test('remove: missing (well-formed) ID -> 404 whether confirmed or not', async () => {
  let res = mockRes();
  await controller.remove({ params: { id: ABSENT_ID }, headers: {} }, res);
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Resource not found' });

  res = mockRes();
  await controller.remove(
    { params: { id: ABSENT_ID }, headers: { 'x-confirm-delete': 'true' } },
    res
  );
  assert.equal(res.statusCode, 404);
});

test('remove: malformed ID -> 400 Invalid resource ID (matches live CastError path)', async () => {
  // Under real Mongoose, 'nope' is not a valid ObjectId: findById /
  // findOneAndDelete throw CastError, which handleControllerError maps to
  // 400. The fake store cannot cast, so simulate the throw here.
  const originalFindOneAndDelete = Resource.findOneAndDelete;
  Resource.findOneAndDelete = async () => {
    const err = new Error("Cast to ObjectId failed for value 'nope'");
    err.name = 'CastError';
    throw err;
  };
  try {
    const res = mockRes();
    await controller.remove({ params: { id: 'nope' }, headers: {} }, res);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, { error: 'Invalid resource ID' });
  } finally {
    Resource.findOneAndDelete = originalFindOneAndDelete;
  }
});

// --- update: conditional write + prod-downgrade block -----------------------

test('update: downgrading a prod record is 403 and writes nothing', async () => {
  seed({ environment: 'prod', name: 'API' });
  const res = mockRes();

  await controller.update(
    { params: { id: 'r1' }, body: { environment: 'dev' }, headers: {} },
    res
  );

  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /Cannot change the environment/);
  assert.equal(calls.findOneAndUpdate.length, 0);
  assert.equal(store.get('r1').environment, 'prod');
});

test('update: normal edit uses conditional {_id, environment} filter', async () => {
  seed({ environment: 'dev', name: 'Old' });
  const res = mockRes();

  await controller.update(
    { params: { id: 'r1' }, body: { name: 'New', cost: 25 }, headers: {} },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(calls.findOneAndUpdate.length, 1);
  assert.deepEqual(calls.findOneAndUpdate[0].filter, {
    _id: 'r1',
    environment: 'dev',
  });
  assert.equal(res.body.name, 'New');
  assert.equal(res.body.cost, 25);
  assert.equal(store.get('r1').name, 'New');
});

test('update: losing the conditional race -> 409, store unchanged by this write', async () => {
  seed({ environment: 'dev', name: 'Old' });
  onBeforeUpdate = () => {
    store.get('r1').environment = 'staging'; // concurrent change lands first
  };
  const res = mockRes();

  await controller.update(
    { params: { id: 'r1' }, body: { name: 'New' }, headers: {} },
    res
  );

  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /concurrently/);
  assert.equal(store.get('r1').name, 'Old');
  assert.equal(store.get('r1').environment, 'staging');
});

test('update: missing (well-formed) record -> 404', async () => {
  const res = mockRes();
  await controller.update(
    { params: { id: ABSENT_ID }, body: { name: 'X' }, headers: {} },
    res
  );
  assert.equal(res.statusCode, 404);
});

// --- groupedCosts: Map aggregation ------------------------------------------

test('groupedCosts: __proto__ and constructor owners aggregate correctly, no pollution', async () => {
  seed({ _id: 'a', owner: '__proto__', environment: 'dev', cost: 10 });
  seed({ _id: 'b', owner: '__proto__', environment: 'dev', cost: 5 });
  seed({ _id: 'c', owner: 'constructor', environment: 'dev', cost: 7 });
  seed({ _id: 'd', owner: 'team-a', environment: 'prod', cost: 3 });
  const res = mockRes();

  await controller.groupedCosts({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  const byOwner = Object.fromEntries(res.body.map((e) => [e.owner, e.total]));
  assert.equal(byOwner['__proto__'], 15);
  assert.equal(byOwner.constructor, 7);
  assert.equal(byOwner['team-a'], 3);
  assert.equal({}.total, undefined);
  assert.equal(Object.prototype.total, undefined);
});

// --- expiry computed fields (additive; seeded relative to the real clock) ---

// UTC midday, `days` from today: avoids midnight flakiness while keeping the
// UTC start-of-day difference exact.
function expiryInDays(days) {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

test('list: responses carry expiryStatus + daysRemaining (expired/today/+3/+8/none)', async () => {
  seed({ _id: 'e-exp', expiryDate: expiryInDays(-2) });
  seed({ _id: 'e-today', expiryDate: expiryInDays(0) });
  seed({ _id: 'e-soon', expiryDate: expiryInDays(3) });
  seed({ _id: 'e-active', expiryDate: expiryInDays(8) });
  seed({ _id: 'e-none', expiryDate: null });
  const res = mockRes();

  await controller.list({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  const byId = Object.fromEntries(res.body.map((r) => [r._id, r]));
  assert.equal(byId['e-exp'].expiryStatus, 'expired');
  assert.equal(byId['e-exp'].daysRemaining, -2);
  assert.equal(byId['e-exp'].isExpired, true);
  assert.equal(byId['e-today'].expiryStatus, 'expiring-soon');
  assert.equal(byId['e-today'].daysRemaining, 0);
  assert.equal(byId['e-today'].isExpired, false);
  assert.equal(byId['e-soon'].expiryStatus, 'expiring-soon');
  assert.equal(byId['e-soon'].daysRemaining, 3);
  assert.equal(byId['e-active'].expiryStatus, 'active');
  assert.equal(byId['e-active'].daysRemaining, 8);
  assert.equal(byId['e-none'].expiryStatus, 'active');
  assert.equal(byId['e-none'].daysRemaining, null);
  assert.equal(byId['e-none'].isExpired, false);
});

test('show: response carries expiryStatus + daysRemaining', async () => {
  seed({ _id: 's1', expiryDate: expiryInDays(5) });
  const res = mockRes();

  await controller.show({ params: { id: 's1' }, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.expiryStatus, 'expiring-soon');
  assert.equal(res.body.daysRemaining, 5);
  assert.equal(res.body.isExpired, false);
});

test('expired endpoint: still returns only truly expired resources (regression)', async () => {
  seed({ _id: 'x-exp', expiryDate: expiryInDays(-1) });
  seed({ _id: 'x-today', expiryDate: expiryInDays(0) });
  seed({ _id: 'x-soon', expiryDate: expiryInDays(2) });
  seed({ _id: 'x-none', expiryDate: null });
  const res = mockRes();

  await controller.expired({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.map((r) => r._id), ['x-exp']);
  assert.equal(res.body[0].expiryStatus, 'expired');
  assert.equal(res.body[0].daysRemaining, -1);
});

test('groupedCosts regression: expiring-soon cost still counts in the active bucket', async () => {
  seed({ _id: 'g1', owner: 'team-x', cost: 40, expiryDate: expiryInDays(3) });
  seed({ _id: 'g2', owner: 'team-x', cost: 10, expiryDate: expiryInDays(-1) });
  const res = mockRes();

  await controller.groupedCosts({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  const entry = res.body.find((e) => e.owner === 'team-x');
  assert.equal(entry.active, 40);
  assert.equal(entry.expired, 10);
  assert.equal(entry.total, 50);
});

// --- recommendations endpoint (real resources via the fake store) -------------

test('recommendations: returns currency/generatedAt/threshold/summary/recommendations from real records', async () => {
  seed({ _id: 'rc-exp-dev', environment: 'dev', cost: 80, expiryDate: expiryInDays(-3) });
  seed({ _id: 'rc-exp-prod', environment: 'prod', cost: 500, expiryDate: expiryInDays(-1) });
  seed({ _id: 'rc-high', environment: 'staging', cost: 300, expiryDate: expiryInDays(20) });
  seed({ _id: 'rc-cheap', environment: 'dev', cost: 5, expiryDate: null });
  const res = mockRes();

  await controller.recommendations({ query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.currency, 'USD');
  assert.equal(res.body.highCostThresholdUsd, 250);
  assert.equal(typeof res.body.generatedAt, 'string');
  assert.ok(!Number.isNaN(Date.parse(res.body.generatedAt)));
  assert.equal(res.body.summary.total, 3);
  assert.deepEqual(res.body.summary.byPriority, { High: 1, Medium: 2, Low: 0 });
  assert.equal(res.body.summary.potentialMonthlySavingsUsd, 80);
  assert.equal(res.body.summary.potentialAnnualSavingsUsd, 960);
  const ids = res.body.recommendations.map((r) => r.resourceId);
  assert.ok(ids.includes('rc-exp-dev'));
  assert.ok(!ids.includes('rc-cheap'));
  const prodRec = res.body.recommendations.find((r) => r.resourceId === 'rc-exp-prod');
  assert.equal(prodRec.potentialMonthlySavingsUsd, 0);
});

test('recommendations: empty inventory -> empty list with zeroed summary', async () => {
  const res = mockRes();
  await controller.recommendations({ query: {}, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.recommendations, []);
  assert.equal(res.body.summary.total, 0);
  assert.equal(res.body.summary.potentialMonthlySavingsUsd, 0);
});

// --- Activity recording on successful mutations only -------------------------
// The fake Resource.prototype.save (above) throws by design for
// remove/update; create-path tests swap in a working save temporarily.

function withWorkingSave(fn) {
  const original = Resource.prototype.save;
  Resource.prototype.save = async function () {
    store.set(String(this._id || 'saved-1'), {
      _id: String(this._id || 'saved-1'),
      name: this.name,
      owner: this.owner,
      environment: this.environment,
      cost: this.cost,
      expiryDate: this.expiryDate,
    });
    return this;
  };
  return (async () => {
    try {
      await fn();
    } finally {
      Resource.prototype.save = original;
    }
  })();
}

test('create: successful save records a created activity with the after snapshot', async () => {
  await withWorkingSave(async () => {
    const res = mockRes();
    await controller.create(
      {
        body: { name: 'New API', owner: 'team-a', environment: 'dev', cost: 42, expiryDate: null },
        headers: {},
      },
      res,
    );
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.activityRecorded, undefined);
    assert.equal(activityRecords.length, 1);
    const rec = activityRecords[0];
    assert.equal(rec.action, 'created');
    assert.equal(rec.resourceName, 'New API');
    assert.equal(rec.environment, 'dev');
    assert.equal(rec.before, null);
    assert.equal(rec.after.name, 'New API');
    assert.equal(rec.after.cost, 42);
  });
});

test('create: activity persistence failure still returns 201 with activityRecorded:false', async () => {
  activityFailNext = true;
  await withWorkingSave(async () => {
    const res = mockRes();
    await controller.create(
      {
        body: { name: 'New API', owner: 'team-a', environment: 'dev', cost: 42, expiryDate: null },
        headers: {},
      },
      res,
    );
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.activityRecorded, false);
    assert.equal(res.body.name, 'New API');
    assert.equal(activityRecords.length, 0);
  });
});

test('update: successful edit records updated with full before/after snapshots', async () => {
  seed({ environment: 'dev', name: 'Old', cost: 10 });
  const res = mockRes();
  await controller.update(
    { params: { id: 'r1' }, body: { name: 'New', cost: 25 }, headers: {} },
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.activityRecorded, undefined);
  assert.equal(activityRecords.length, 1);
  const rec = activityRecords[0];
  assert.equal(rec.action, 'updated');
  assert.equal(rec.before.name, 'Old');
  assert.equal(rec.before.cost, 10);
  assert.equal(rec.after.name, 'New');
  assert.equal(rec.after.cost, 25);
  assert.equal(rec.resourceName, 'New');
});

test('update: activity persistence failure returns success with activityRecorded:false', async () => {
  seed({ environment: 'dev', name: 'Old', cost: 10 });
  activityFailNext = true;
  const res = mockRes();
  await controller.update(
    { params: { id: 'r1' }, body: { cost: 99 }, headers: {} },
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.activityRecorded, false);
  assert.equal(res.body.cost, 99); // operation itself succeeded
  assert.equal(activityRecords.length, 0);
});

test('update: blocked prod downgrade records nothing', async () => {
  seed({ environment: 'prod', name: 'API' });
  const res = mockRes();
  await controller.update(
    { params: { id: 'r1' }, body: { environment: 'dev' }, headers: {} },
    res,
  );
  assert.equal(res.statusCode, 403);
  assert.equal(activityRecords.length, 0);
});

test('update: concurrent conflict (409) records nothing', async () => {
  seed({ environment: 'dev', name: 'Old' });
  onBeforeUpdate = () => {
    store.get('r1').environment = 'staging';
  };
  const res = mockRes();
  await controller.update(
    { params: { id: 'r1' }, body: { name: 'New' }, headers: {} },
    res,
  );
  assert.equal(res.statusCode, 409);
  assert.equal(activityRecords.length, 0);
});

test('remove: successful delete records deleted; history survives resource removal', async () => {
  seed({ environment: 'dev', name: 'Doomed', cost: 33 });
  const res = mockRes();
  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { message: 'Resource deleted' });
  assert.equal(store.has('r1'), false); // resource gone...
  assert.equal(activityRecords.length, 1); // ...history remains in the Activity store
  const rec = activityRecords[0];
  assert.equal(rec.action, 'deleted');
  assert.equal(rec.resourceName, 'Doomed');
  assert.equal(rec.environment, 'dev');
  assert.equal(rec.before.name, 'Doomed');
  assert.equal(rec.before.cost, 33);
  assert.equal(rec.after, null);
});

test('remove: activity persistence failure still deletes, flagged activityRecorded:false', async () => {
  seed({ environment: 'dev', name: 'Doomed' });
  activityFailNext = true;
  const res = mockRes();
  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { message: 'Resource deleted', activityRecorded: false });
  assert.equal(store.has('r1'), false);
  assert.equal(activityRecords.length, 0);
});

test('remove: blocked unconfirmed prod delete records nothing', async () => {
  seed({ environment: 'prod' });
  const res = mockRes();
  await controller.remove({ params: { id: 'r1' }, headers: {} }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(activityRecords.length, 0);
  assert.equal(store.has('r1'), true);
});

test('remove: missing resource (404) records nothing', async () => {
  const res = mockRes();
  await controller.remove({ params: { id: ABSENT_ID }, headers: {} }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(activityRecords.length, 0);
});
