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
