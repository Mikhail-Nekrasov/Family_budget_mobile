const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

// Exercise the real hook with deterministic React state and focus lifecycle adapters.
function mount(options = {}) {
  const slots = [];
  let cursor = 0;
  let focusCallback;
  let cleanup;
  const effects = { saved: [], errors: [], writes: [] };
  const react = {
    useRef(value) {
      const index = cursor++;
      slots[index] ??= { current: value };
      return slots[index];
    },
    useState(value) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = value;
      return [slots[index], (next) => {
        slots[index] = typeof next === 'function' ? next(slots[index]) : next;
      }];
    },
    useCallback(callback, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
        slots[index] = { callback, deps };
      }
      return slots[index].callback;
    },
  };
  const file = path.resolve(__dirname, '../src/hooks/use-reorder-draft.ts');
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require(name) {
    if (name === 'react') return react;
    if (name === 'expo-router') return { useFocusEffect(callback) {
      if (callback !== focusCallback) {
        cleanup?.();
        focusCallback = callback;
        cleanup = callback();
      }
    } };
    throw new Error(`Unexpected dependency ${name}`);
  } }, { filename: file });
  return {
    effects,
    leave() { cleanup?.(); cleanup = undefined; },
    render() {
      cursor = 0;
      return exports.useReorderDraft({
        save: async (rows) => { effects.writes.push(Array.from(rows, (row) => row.syncId)); await options.save?.(rows); },
        onSaved: (rows) => effects.saved.push(Array.from(rows, (row) => row.syncId)),
        onError: (error) => effects.errors.push(error),
      });
    },
  };
}
const rows = ['a', 'b', 'c'].map((syncId) => ({ syncId }));
const ids = (draft) => Array.from(draft, ({ syncId }) => syncId);

test('dragging stays in memory; leaving discards all moves and exits reorder mode', () => {
  const screen = mount();
  let hook = screen.render();
  hook.begin(rows);
  hook.move(0, 2);
  hook.move(0, 1);
  hook = screen.render();
  assert.deepEqual(ids(hook.draftRows), ['c', 'b', 'a']);
  assert.deepEqual(screen.effects.writes, []);
  screen.leave();
  hook = screen.render();
  assert.equal(hook.draftRows, null);
  hook.begin(rows);
  assert.deepEqual(ids(screen.render().draftRows), ['a', 'b', 'c']);
});

test('switching a tab cancels its draft without writing an order', () => {
  const screen = mount();
  const hook = screen.render();
  hook.begin(rows);
  hook.move(0, 1);
  hook.cancel();
  assert.equal(screen.render().draftRows, null);
  assert.deepEqual(screen.effects.writes, []);
});

test('only confirming saves the final order, once, and exits reorder mode', async () => {
  let complete;
  const screen = mount({ save: () => new Promise((resolve) => { complete = resolve; }) });
  let hook = screen.render();
  hook.begin(rows);
  hook.move(0, 2);
  const finish = hook.finish();
  await hook.finish();
  hook.move(0, 1);
  hook = screen.render();
  assert.equal(hook.saving, true);
  assert.deepEqual(ids(hook.draftRows), ['b', 'c', 'a']);
  assert.deepEqual(screen.effects.writes, [['b', 'c', 'a']]);
  complete();
  await finish;
  hook = screen.render();
  assert.equal(hook.draftRows, null);
  assert.equal(hook.saving, false);
  assert.deepEqual(screen.effects.saved, [['b', 'c', 'a']]);
});

test('unchanged order, including moving back, does not create a sync change', async () => {
  const screen = mount();
  const hook = screen.render();
  hook.begin(rows);
  hook.move(0, 2);
  hook.move(2, 0);
  await hook.finish();
  assert.equal(screen.render().draftRows, null);
  assert.deepEqual(screen.effects.writes, []);
});

test('failed confirmation preserves the draft for retry or cancellation', async () => {
  let fail = true;
  const screen = mount({ save: () => { if (fail) throw new Error('write failed'); } });
  let hook = screen.render();
  hook.begin(rows);
  hook.move(0, 1);
  await hook.finish();
  hook = screen.render();
  assert.deepEqual(ids(hook.draftRows), ['b', 'a', 'c']);
  assert.equal(hook.saving, false);
  assert.equal(screen.effects.errors.length, 1);
  assert.deepEqual(screen.effects.saved, []);
  fail = false;
  await hook.finish();
  assert.equal(screen.render().draftRows, null);
  assert.deepEqual(screen.effects.saved, [['b', 'a', 'c']]);
});

test('leaving during an explicitly confirmed save cannot restore the old draft later', async () => {
  let complete;
  const screen = mount({ save: () => new Promise((resolve) => { complete = resolve; }) });
  const hook = screen.render();
  hook.begin(rows);
  hook.move(0, 2);
  const finish = hook.finish();
  screen.leave();
  complete();
  await finish;
  assert.equal(screen.render().draftRows, null);
  assert.deepEqual(screen.effects.saved, []);
});
