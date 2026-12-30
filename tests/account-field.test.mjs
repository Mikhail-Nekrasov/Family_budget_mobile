import test from 'node:test';
import assert from 'node:assert/strict';
import { accountFieldStyle } from '../src/utils/account-field.ts';

const colors = { surface: 'surface', inputBorder: 'outline', accent: 'focus', danger: 'error' };
const style = state => accountFieldStyle(colors, state);

test('account fields preserve dimensions when focus, validation or availability changes', () => {
  const base = style({});
  assert.equal(base.borderColor, 'outline');
  assert.equal(base.borderWidth, 1);
  assert.equal(base.minHeight, 52);
  for (const [state, borderColor, opacity] of [
    [{ focused: true }, 'focus', 1],
    [{ focused: true, invalid: true }, 'error', 1],
    [{ focused: true, busy: true }, 'outline', 0.6],
    [{ locked: true, busy: true, invalid: true }, 'transparent', 1],
  ]) assert.deepEqual(style(state), { ...base, borderColor, opacity });
});
