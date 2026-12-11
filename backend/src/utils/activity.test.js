const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { toActivitySnapshot, buildActivityRecord, recordActivity } = require('./activity');
const Activity = require('../models/Activity');

// Stub persistence: capture created records instead of writing to MongoDB.
let createdRecords = [];
let failNextCreate = false;
Activity.create = async (record) => {
  if (failNextCreate) {
    failNextCreate = false;
    throw new Error('activity store unavailable');
  }
  createdRecords.push(record);
  return record;
};

beforeEach(() => {
  createdRecords = [];
  failNextCreate = false;
});

function doc(overrides = {}) {
  return {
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
}

test('toActivitySnapshot keeps only allow-listed fields (unsafe extras excluded)', () => {
  const dirty = doc({
    password: 'hunter2',
    mongoUri: 'mongodb://user:pass@host/db',
    __v: 3,
    hacked: { $gt: '' },
  });
  const snapshot = toActivitySnapshot(dirty);
  assert.deepEqual(Object.keys(snapshot).sort(), [
    '_id', 'cost', 'createdAt', 'environment', 'expiryDate', 'name', 'owner', 'updatedAt',
  ].sort());
  assert.equal(snapshot.password, undefined);
  assert.equal(snapshot.mongoUri, undefined);
  assert.equal(snapshot.__v, undefined);
});

test('toActivitySnapshot works with Mongoose-like toObject() docs and stringifies _id', () => {
  const mongooseLike = {
    _id: { toString: () => '507f1f77bcf86cd799439011' },
    toObject() {
      return { _id: this._id, name: 'DB', environment: 'prod', cost: 5, secret: 'x' };
    },
  };
  const snapshot = toActivitySnapshot(mongooseLike);
  assert.equal(snapshot._id, '507f1f77bcf86cd799439011');
  assert.equal(snapshot.secret, undefined);
});

test('toActivitySnapshot(null) -> null', () => {
  assert.equal(toActivitySnapshot(null), null);
  assert.equal(toActivitySnapshot(undefined), null);
});

test('buildActivityRecord create: after snapshot only, identity from after', () => {
  const after = doc({ name: 'New API' });
  const record = buildActivityRecord('created', null, after);
  assert.equal(record.action, 'created');
  assert.equal(record.resourceId, 'r1');
  assert.equal(record.resourceName, 'New API');
  assert.equal(record.environment, 'dev');
  assert.equal(record.before, null);
  assert.equal(record.after.name, 'New API');
});

test('buildActivityRecord update: full before and after snapshots', () => {
  const before = doc({ cost: 10, name: 'Old' });
  const after = doc({ cost: 25, name: 'New' });
  const record = buildActivityRecord('updated', before, after);
  assert.equal(record.before.cost, 10);
  assert.equal(record.after.cost, 25);
  assert.equal(record.resourceName, 'New'); // identity from after
});

test('buildActivityRecord delete: identity from before, after is null', () => {
  const before = doc({ name: 'Gone', environment: 'staging' });
  const record = buildActivityRecord('deleted', before, null);
  assert.equal(record.resourceName, 'Gone');
  assert.equal(record.environment, 'staging');
  assert.equal(record.after, null);
  assert.equal(record.before.name, 'Gone');
});

test('recordActivity persists through the Activity model', async () => {
  await recordActivity('created', null, doc());
  assert.equal(createdRecords.length, 1);
  assert.equal(createdRecords[0].action, 'created');
});

test('recordActivity throws on persistence failure (controllers handle explicitly)', async () => {
  failNextCreate = true;
  await assert.rejects(() => recordActivity('created', null, doc()), /unavailable/);
  assert.equal(createdRecords.length, 0);
});
