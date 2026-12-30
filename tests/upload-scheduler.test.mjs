import assert from 'node:assert/strict';
import test from 'node:test';
import { createBudgetUploadScheduler } from '../src/services/budget-upload-scheduler.ts';

function fixture(t, run) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const scheduler = createBudgetUploadScheduler(run, () => true);
  t.after(() => scheduler.dispose());
  scheduler.setAvailable(true);
  return scheduler;
}

test('drain existing batches without debouncing but debounce new edits', async t => {
  let runs = 0;
  const scheduler = fixture(t, async () => ++runs < 3 ? 'more' : 'complete');
  t.mock.timers.tick(249);
  assert.equal(runs, 0);
  t.mock.timers.tick(1);
  await Promise.resolve();
  t.mock.timers.tick(0);
  assert.equal(runs, 2);
  await Promise.resolve();
  t.mock.timers.tick(0);
  assert.equal(runs, 3);
  await Promise.resolve();
  scheduler.wake();
  scheduler.wake();
  t.mock.timers.tick(249);
  assert.equal(runs, 3);
  t.mock.timers.tick(1);
  assert.equal(runs, 4);
});

test('retry delays remain exponential and blocked uploads require resume', async t => {
  let runs = 0;
  const scheduler = fixture(t, async () => {
    if (++runs < 3) throw Error('offline');
    return 'blocked';
  });
  t.mock.timers.tick(250);
  for (const delay of [2000, 4000]) {
    await Promise.resolve();
    const before = runs;
    t.mock.timers.tick(delay - 1);
    assert.equal(runs, before);
    t.mock.timers.tick(1);
    assert.equal(runs, before + 1);
  }
  await Promise.resolve();
  scheduler.wake();
  t.mock.timers.tick(60000);
  assert.equal(runs, 3);
  scheduler.resume();
  t.mock.timers.tick(250);
  assert.equal(runs, 4);
});

test('no overlap and no continuation after going offline or disposing', async t => {
  let release;
  let runs = 0;
  const scheduler = fixture(t, () => {
    runs++;
    return new Promise(resolve => { release = resolve; });
  });
  t.mock.timers.tick(250);
  scheduler.wake();
  t.mock.timers.tick(5000);
  assert.equal(runs, 1);
  scheduler.setAvailable(false);
  release('more');
  await Promise.resolve();
  t.mock.timers.tick(5000);
  assert.equal(runs, 1);
  scheduler.setAvailable(true);
  t.mock.timers.tick(250);
  assert.equal(runs, 2);
  release('more');
  await Promise.resolve();
  scheduler.dispose();
  t.mock.timers.tick(5000);
  assert.equal(runs, 2);
});

test('manual refresh stays available during unrelated work but respects sync and conflict locks', async () => {
  const { canRefreshBudget } = await import('../src/services/budget-upload-scheduler.ts');
  for (const phase of ['waiting', 'offline', 'synced', 'pending', 'retrying', 'conflict']) {
    const status = { phase, checkingNetwork: false, conflicts: [] };
    assert.equal(canRefreshBudget(status), true);
    assert.equal(canRefreshBudget({ ...status, checkingNetwork: true }), false);
    assert.equal(canRefreshBudget({ ...status, conflicts: [{}] }), false);
  }
  for (const phase of ['uploading', 'downloading', 'failed', 'legacy']) {
    assert.equal(canRefreshBudget({ phase, checkingNetwork: false, conflicts: [] }), false);
  }
});

test('joining an automatic sync waiting for its session does not schedule another download', async t => {
  const wait = Promise.withResolvers();
  let runs = 0;
  const scheduler = fixture(t, () => { runs++; return wait.promise; });
  t.mock.timers.tick(250);
  scheduler.retryNow(true);
  scheduler.retryNow(true);
  wait.resolve('complete');
  await Promise.resolve();
  t.mock.timers.tick(1000);
  assert.equal(runs, 1);
  scheduler.retryNow(true);
  t.mock.timers.tick(0);
  assert.equal(runs, 2);
});

test('manual indicator ignores automatic completions, double taps and early finishes', async t => {
  const { createRefreshIndicator } = await import('../src/services/budget-upload-scheduler.ts');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const visibility = [];
  let now = 0;
  const indicator = createRefreshIndicator(value => visibility.push(value), () => now);
  indicator.finish();
  assert.deepEqual(visibility, []);
  assert.equal(indicator.begin(), true);
  assert.equal(indicator.begin(), false);
  now = 80;
  indicator.finish();
  indicator.finish();
  t.mock.timers.tick(419);
  assert.deepEqual(visibility, [true]);
  t.mock.timers.tick(1);
  assert.deepEqual(visibility, [true, false]);
  assert.equal(indicator.begin(), true);
  now += 1800;
  indicator.finish();
  assert.deepEqual(visibility, [true, false, true, false]);
});

test('disposing a pending refresh clears its timer and cannot affect a new profile', async t => {
  const { createRefreshIndicator } = await import('../src/services/budget-upload-scheduler.ts');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const visibility = [];
  const indicator = createRefreshIndicator(value => visibility.push(value), () => 0);
  indicator.begin();
  indicator.finish();
  indicator.dispose();
  indicator.finish();
  t.mock.timers.tick(1000);
  assert.deepEqual(visibility, [true, false]);
});
