import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBudgetSessionQueue } from '../src/services/budget-session-queue.ts';

test('concurrent requests use one session in order and a failure releases the next request', async () => {
  const enqueue = createBudgetSessionQueue();
  const events = [];
  const first = enqueue(async () => {
    events.push('permissions start');
    await Promise.resolve();
    events.push('permissions finish');
    throw new Error('request failed');
  });
  const second = enqueue(async () => { events.push('categories'); return 'loaded'; });
  const third = enqueue(async () => { events.push('sync'); });
  await assert.rejects(first, /request failed/);
  assert.equal(await second, 'loaded');
  await third;
  assert.deepEqual(events, ['permissions start', 'permissions finish', 'categories', 'sync']);
});

test('manual refresh waits for group traffic and logout waits for accepted work', async () => {
  const enqueue = createBudgetSessionQueue();
  const events = [];
  const group = Promise.withResolvers();
  const reload = Promise.withResolvers();
  const inbox = enqueue(async () => { events.push('inbox'); await group.promise; });
  const refresh = enqueue(async () => { events.push('refresh'); await reload.promise; });
  const logout = enqueue.settled().then(() => events.push('logout'));
  await Promise.resolve();
  assert.deepEqual(events, ['inbox']);
  group.resolve();
  await inbox;
  await Promise.resolve();
  assert.deepEqual(events, ['inbox', 'refresh']);
  reload.resolve();
  await Promise.all([refresh, logout]);
  assert.deepEqual(events, ['inbox', 'refresh', 'logout']);
});

test('a failed background request does not block sign out', async () => {
  const enqueue = createBudgetSessionQueue();
  const failure = enqueue(async () => { throw new Error('offline'); });
  const settled = enqueue.settled();
  await assert.rejects(failure, /offline/);
  await settled;
});
