import test from 'node:test';
import assert from 'node:assert/strict';
import { syncMessage } from '../src/utils/message-tone.ts';

test('normal sync phases and queued changes remain neutral', () => {
  for (const phase of ['waiting', 'pending', 'uploading', 'downloading', 'synced']) {
    assert.deepEqual(syncMessage(phase, false, false), { disconnected: false, tone: 'info' });
  }
  assert.equal(syncMessage('pending', true, false).tone, 'info');
});

test('loss of connectivity suppresses retry and failure warnings', () => {
  for (const phase of ['offline', 'retrying', 'failed']) {
    assert.deepEqual(syncMessage(phase, true, false), { disconnected: true, tone: 'info' });
  }
  assert.equal(syncMessage('offline', false, false).tone, 'info');
  assert.equal(syncMessage('failed', false, false).tone, 'error');
  assert.equal(syncMessage('retrying', false, false).tone, 'warning');
});

test('sign-in and conflicts still require attention', () => {
  for (const phase of ['legacy', 'conflict']) {
    assert.equal(syncMessage(phase, true, false).tone, 'warning');
  }
  assert.deepEqual(syncMessage('offline', true, true), { disconnected: false, tone: 'warning' });
});
