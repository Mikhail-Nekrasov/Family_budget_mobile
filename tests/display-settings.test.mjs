import test from 'node:test';
import assert from 'node:assert/strict';
import { displayKeys, fixedChartSize, searchTop, readDisplaySettings } from '../src/utils/display-settings.ts';

test('existing installs keep the illustrated background and scrolling lists', () => {
  const original = { plainBackground: false, pinHomeChart: false, pinAnalyticsChart: false, sectorOrder: 'listOrder' };
  assert.deepEqual(readDisplaySettings(null), original);
  assert.deepEqual(readDisplaySettings('{"pinHomeChart":"false","pinAnalyticsChart":1}'), original);
  for (const key of displayKeys) {
    assert.deepEqual(readDisplaySettings(JSON.stringify({ [key]: true })), { ...original, [key]: true });
  }
  assert.throws(() => readDisplaySettings('{'), SyntaxError);
});

test('old preferences retain their flags and invalid orders use the original order', () => {
  assert.equal(readDisplaySettings('{"pinHomeChart":true}').pinHomeChart, true);
  assert.equal(readDisplaySettings('{"sectorOrder":"unexpected"}').sectorOrder, 'listOrder');
  assert.equal(readDisplaySettings('{"sectorOrder":"amountDescending"}').sectorOrder, 'amountDescending');
});

test('pinned search moves only the field and only when covered', () => {
  for (const [height, bottom, keyboard] of [[720, 34, 336], [620, 0, 280], [500, 0, 240]]) {
    const size = fixedChartSize(280, height, bottom, true);
    const slot = size + 110;
    assert.equal(searchTop(slot, height, 0, 58), slot);
    const top = searchTop(slot, height, keyboard, 58);
    assert.ok(top <= slot && top + 58 <= height - keyboard);
    assert.ok(height - bottom - size - 230 >= 88);
  }
  assert.equal(searchTop(340, 820, 300, 58), 340);
  assert.equal(fixedChartSize(280, 720, 34, false), 280);
});
