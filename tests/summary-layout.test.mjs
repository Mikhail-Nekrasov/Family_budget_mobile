import test from 'node:test';
import assert from 'node:assert/strict';
import { summaryLayout } from '../src/utils/summary-layout.ts';

test('summary changes only the reset control when space runs out', () => {
  const fit = h => summaryLayout(280, h, 224, true, true);
  assert.deepEqual(fit(572), { compact: false, gap: 8 });
  assert.deepEqual(fit(571), { compact: true, gap: 8 });
  assert.deepEqual(fit(520), { compact: true, gap: 8 });
  assert.deepEqual(fit(519), { compact: true, gap: 8 });
});

test('overflow preserves spacing without resizing the chart or adding an inactive reset', () => {
  assert.deepEqual(summaryLayout(280, 300, 256, false, true), { compact: false, gap: 8 });
  assert.deepEqual(summaryLayout(240, 250, 196, true, true), { compact: true, gap: 8 });
});

test('without the overspending warning the full reset stays visible even on short screens', () => {
  assert.deepEqual(summaryLayout(280, 300, 184, true, false), { compact: false, gap: 8 });
});
