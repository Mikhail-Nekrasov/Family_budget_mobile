import assert from 'node:assert/strict';
import test from 'node:test';
import { AVATAR_COLORS, avatarLetter, userAvatarColor } from '../src/utils/user-avatar.ts';
import { ACCOUNT_ICON_COLOR_ROWS, GROUP_ICON_COLOR_ROWS, ICON_COLOR_ROWS } from '../src/constants/icon-colors.ts';
import { isDeletedUser } from '../src/utils/deleted-user.ts';

test('18 distinct backgrounds outside the selectable palettes with readable white letters', () => {
  const existing = new Set([...ICON_COLOR_ROWS, ...ACCOUNT_ICON_COLOR_ROWS, ...GROUP_ICON_COLOR_ROWS].flat());
  assert.equal(AVATAR_COLORS.length, 18);
  assert.equal(new Set(AVATAR_COLORS).size, 18);
  for (const color of AVATAR_COLORS) {
    assert.ok(!existing.has(color));
    const [r, g, b] = color.slice(1).match(/../g).map(hex => {
      const c = parseInt(hex, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    assert.ok(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5, color);
  }
});

test('same account color from session, group membership and invitation preview', () => {
  for (let id = 1; id <= 81; id++) {
    assert.equal(userAvatarColor(id), AVATAR_COLORS[id % 18]);
    assert.equal(userAvatarColor(String(id)), userAvatarColor(undefined, id % 18));
  }
  assert.equal(userAvatarColor('9223372036854775807'), AVATAR_COLORS[Number(9223372036854775807n % 18n)]);
  assert.equal(userAvatarColor(null), '#667085');
  assert.equal(userAvatarColor(undefined, 18), '#667085');
});

test('one uppercase initial, including Unicode and numbers', () => {
  for (const [name, expected] of [['  михаил Н', 'М'], ['anna_b', 'A'], ['42', '4'],
    ['e\u0301mile', 'É'], ['𐐨', '𐐀'], ['ßeta', 'S'], [' ', '']]) {
    assert.equal(avatarLetter(name), expected);
  }
  assert.ok(isDeletedUser('Deleted Account'));
});
