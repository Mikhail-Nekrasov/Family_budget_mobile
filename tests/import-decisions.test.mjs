import assert from 'node:assert/strict';
import test from 'node:test';
import { importDecisions } from '../src/services/import-decisions.ts';

const items = ['entry', 'account', 'category', 'transfer'].map((kind, i) => ({ kind, syncId: String(i) }));

test('one choice applies across all remaining kinds without overwriting earlier decisions', () => {
  const prior = importDecisions(items, [], 'current', false);
  assert.deepEqual(importDecisions(items, prior, 'file', true), ['current', 'file', 'file', 'file']);
  assert.deepEqual(prior, ['current']);
});

test('bulk keep handles thousands of conflicts and stops at the last one', () => {
  const batch = Array.from({ length: 5000 }, (_, i) => ({ kind: 'entry', syncId: String(i) }));
  const prior = importDecisions(batch, [], 'current', true);
  assert.deepEqual(prior, Array(5000).fill('current'));
  assert.throws(() => importDecisions(batch, prior, 'file', false), RangeError);
});

test('return from review can revise a bulk choice without losing earlier decisions', () => {
  const prior = importDecisions(items, [], 'file', false);
  const review = importDecisions(items, prior, 'current', true);
  const resumed = review.slice(0, prior.length);
  assert.deepEqual(resumed, ['file']);
  assert.deepEqual(importDecisions(items, resumed, 'file', false), ['file', 'file']);
});
