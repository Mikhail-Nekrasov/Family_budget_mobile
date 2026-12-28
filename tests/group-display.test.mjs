import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedDirectory, createPreviewCache } from '../src/services/group-display.ts';

test('Local group cards retain appearance and members even with a partial snapshot', () => {
  const group = { id: 8, name: 'Group', iconKey: 'cash', iconColor: '#112233' };
  const members = [{ userId: 7, username: 'Example' }];
  const rows = [{ source: { group }, snapshot: { members } }, { source: { group: { id: 9 } } }];
  assert.deepEqual(cachedDirectory(rows), [{ ...group, members }, { id: 9, members: [] }]);
});

test('Preview is limited to the matching link, current session and one minute', () => {
  const cache = createPreviewCache();
  const value = { expires: 90000 };
  cache.save('one', value, 0);
  assert.equal(cache.read('one', 5), value);
  assert.equal(cache.read('two', 5), undefined);
  assert.equal(createPreviewCache().read('one', 5), undefined);
  assert.equal(cache.read('one', 60000), undefined);
});

test('Preview expires with the invitation and is cleared after a decision', () => {
  const cache = createPreviewCache();
  cache.save('key', { expires: 10 }, 0);
  assert.equal(cache.read('key', 10), undefined);
  cache.save('key', { expires: 40 }, 20);
  cache.clear();
  assert.equal(cache.read('key', 21), undefined);
});
