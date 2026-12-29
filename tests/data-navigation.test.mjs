import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const settings = new URL('../src/app/(budget)/settings/', import.meta.url);
const data = readFileSync(new URL('data.tsx', settings), 'utf8');
const account = readFileSync(new URL('account.tsx', settings), 'utf8');

// Exercise the actual handlers with a simulated render after setLeaving.
function navigate(page, direct, action) {
  const calls = [];
  let leaving = false;
  const dispatched = { current: false };
  const ctx = {
    direct, page, lastStep: 1, choices: ['file', 'current'],
    save: { detach() {} },
    router: {
      back: () => calls.push('back'),
      dismissTo: route => calls.push(route),
    },
    useState: () => [leaving, value => { leaving = value; }],
    useRef: () => dispatched,
    usePreventRemove: enabled => { ctx.guarded = enabled; },
    useEffect: effect => { ctx.effect = effect; },
    setMessage() {}, setChoices() {},
    setPage: step => calls.push(step),
    reset: () => calls.push('home'),
  };
  const handlers = data.slice(data.indexOf('  const nested ='), data.indexOf('  async function run('));
  runInNewContext(handlers + '\n' + action + '()', { ...ctx });
  if (leaving) {
    runInNewContext(handlers, { ...ctx });
    assert.equal(ctx.guarded, false);
    ctx.effect();
    ctx.effect();
  }
  assert.equal(calls.length, 1);
  return calls[0];
}

test('Back keeps the preceding step while Cancel exits all data screens', () => {
  for (const [page, previous] of Object.entries({
    home: 'back', export: 'home', preview: 'home', compare: 'preview', review: 'compare',
  })) {
    assert.equal(navigate(page, false, 'back'), previous);
    assert.equal(navigate(page, false, 'cancel'), '/settings/account');
  }
});

test('only Cancel clears the deletion flow on return from direct export', () => {
  assert.equal(navigate('export', true, 'back'), 'back');
  const route = navigate('export', true, 'cancel');
  assert.equal(route.pathname, '/settings/account');
  assert.ok(route.params.cancelledExport);
  assert.match(account, /<AccountFlow key=\{cancelledExport/);
  assert.match(account, /useState<Page>\('main'\)/);
});
