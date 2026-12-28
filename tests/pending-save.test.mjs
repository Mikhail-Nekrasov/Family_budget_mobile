import test from 'node:test';
import assert from 'node:assert/strict';
import { beginSave, saving, subscribeSaves } from '../src/services/pending-save.ts';

test('Leaving and reopening while saving cannot pop the new screen or submit twice', async () => {
  const events = [];
  let visit = 1;
  const unsubscribe = subscribeSaves(() => events.push(saving('group')));
  const first = beginSave('group', () => visit === 1);
  let complete;
  const response = new Promise(resolve => { complete = resolve; });
  const result = response.then(() => {
    events.push('refresh');
    if (first.visible()) events.push('back');
  }).finally(first.finish);
  visit++;
  assert.equal(beginSave('group', () => true), undefined);
  complete();
  await result;
  assert.deepEqual(events, [true, 'refresh', false]);
  unsubscribe();
  const next = beginSave('group', () => true);
  first.finish();
  assert.equal(saving('group'), true);
  next.finish();
});

test('A timeout releases the key, unrelated saves remain independent', async () => {
  const a = beginSave('a', () => true);
  const b = beginSave('b', () => true);
  assert.equal(beginSave('hidden', () => false), undefined);
  assert.equal(b.visible(), true);
  await assert.rejects(Promise.reject(Error('timeout')).finally(a.finish), /timeout/);
  assert.equal(saving('a'), false);
  assert.equal(saving('b'), true);
  b.finish();
});
