import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/components/accounts/account-transfer-list.tsx', import.meta.url), 'utf8');
const handlers = source.split('const pan = usePanGesture(')[1].split('\n  });')[0] + '\n}';
const hitTest = source.split('function accountAt(')[1].split('\n}')[0].replace(/^[^{]*\{/, '');

test('Account drag reads live positions in gesture callbacks and respects cancellation', () => {
  assert.doesNotMatch(handlers, /\.value\b/);
  let offset = 0;
  let active = null;
  const results = [];
  const pan = runInNewContext('function accountAt(frames,x,y) {' + hitTest + '\n}\n(' + handlers + ')', {
    enabled: true,
    frames: { get: () => ({
      a: { x: 0, y: 0, width: 100, height: 50 },
      b: { x: 0, y: 50, width: 100, height: 50 },
    }) },
    viewportHeight: { get: () => 100 },
    scrollY: { get: () => offset },
    drag: { get: () => active, set: value => { active = value; } },
    point: { set() {} },
    scheduleOnRN: (fn, ...args) => fn(...args),
    startTransfer() {},
    finishTransfer: (from, to) => results.push([from, to]),
  });
  assert.equal(pan.activateAfterLongPress, 450);
  for (const [y, canceled, scroll] of [[10, false, 50], [60, true, 0], [10, false, 0], [-1, false, 60]]) {
    offset = 0;
    pan.onActivate({ x: 10, y: 10 });
    offset = scroll;
    pan.onUpdate({ x: 10, y });
    pan.onDeactivate({ x: 10, y, canceled });
    assert.equal(active, null);
  }
  assert.deepEqual(results, [['a', 'b'], ['a', null], ['a', null], ['a', null]]);
});
