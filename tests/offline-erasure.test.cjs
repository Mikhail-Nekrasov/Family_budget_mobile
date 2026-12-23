const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

function fixture() {
  let vault = { active: { user: { userId: '1', username: 'old' }, token: 'test-token' }, pending: [] };
  const removed = [];
  let result = false;
  class ApiError extends Error { status = 401; }
  const mocks = {
    'expo-device': {},
    'expo-sqlite': { deleteDatabaseAsync: async name => removed.push(name) },
    'expo-crypto': { CryptoDigestAlgorithm: {}, digestStringAsync: async (_, s) => createHash('sha256').update(s).digest('hex') },
    'expo-secure-store': {
      getItemAsync: async () => JSON.stringify(vault),
      setItemAsync: async (_, value) => { vault = JSON.parse(value); },
    },
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getAllKeys: async () => ['bulk-share.1.3', 'bulk-share.11.3', 'settings.language', 'group-summary.personal.1'],
      multiRemove: async keys => removed.push(...keys),
    } },
    '@/config/api': { API_BASE_URL: 'https://test.invalid' },
    '@/api/api-error': { ApiError },
    '@/api/api-client': { apiRequest: async (path, request) => {
      if (path.endsWith('/restore')) throw new ApiError();
      assert.equal(path, '/api/auth/mobile/erased');
      assert.deepEqual(JSON.parse(request.body), { digest: createHash('sha256').update('test-token').digest('hex') });
      if (result instanceof Error) throw result;
      return result;
    } },
  };
  const source = fs.readFileSync(require.resolve('../src/api/api-auth.ts'), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const api = {};
  new Function('require', 'exports', js.outputText)(id => mocks[id], api);
  return { api, removed, vault: () => vault, answer: value => { result = value; } };
}

test('revocation preserves unsynced data until deletion is confirmed', async () => {
  const { api, removed, vault, answer } = fixture();
  assert.equal(await api.restoreProfile(), null);
  assert.equal(vault().active.token, null);
  answer(new Error('offline'));
  await assert.rejects(api.checkErasedProfiles(() => true));
  for (const response of [false, null, 'true']) {
    answer(response);
    assert.equal(await api.checkErasedProfiles(() => true), undefined);
  }
  assert.deepEqual(removed, []);
  answer(true);
  assert.equal(await api.checkErasedProfiles(() => true), '1');
  const name = await api.profileDatabaseName('1');
  await api.scheduleErasure(name);
  await api.finishErasure();
  assert.equal(vault().active, null);
  assert.deepEqual(removed, ['bulk-share.1.3', 'group-summary.personal.1', name]);
});

test('erasing a signed-out profile leaves the current account and its settings intact', async () => {
  const { api, removed, vault, answer } = fixture();
  await api.lockLocalProfile();
  vault().active = { user: { userId: '11', username: 'current' }, token: 'other' };
  answer(true);
  await api.checkErasedProfiles(() => true);
  await api.checkErasedProfiles(() => true);
  assert.equal(vault().active.token, 'other');
  assert.deepEqual(removed, ['bulk-share.1.3', 'group-summary.personal.1', await api.profileDatabaseName('1')]);
});
