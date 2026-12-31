import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const storage = new Map();
globalThis.settingsStorage = {
  async getAllKeys() { return [...storage.keys()]; },
  async multiRemove(keys) { keys.forEach(key => storage.delete(key)); },
  async getItem(key) { return storage.get(key) ?? null; },
  async setItem(key, value) { storage.set(key, value); },
  async removeItem(key) { storage.delete(key); },
};
const authMocks = {
  'expo-sqlite': 'export async function deleteDatabaseAsync() {}',
  'expo-secure-store': `export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 1;
    export async function getItemAsync(){ return JSON.stringify(globalThis.settingsVault); }
    export async function setItemAsync(_, data){ globalThis.settingsVault = JSON.parse(data); }`,
  'expo-crypto': `export { randomUUID } from 'node:crypto';
    export const CryptoDigestAlgorithm = { SHA256: 'sha256' };
    export const digestStringAsync = async () => 'test-host';`,
  'expo-device': 'export const modelName = "Test"',
  '@/config/api': 'export const API_BASE_URL = "https://settings.invalid"',
  '@/api/api-client': 'export function apiRequest(){throw Error("Unexpected request")}',
  '@/api/api-error': 'export class ApiError extends Error {}',
};
registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(authMocks, name)) return next('data:text/javascript,' + encodeURIComponent(authMocks[name]), context);
    if (name === '@react-native-async-storage/async-storage') {
      return next('data:text/javascript,export default globalThis.settingsStorage', context);
    }
    if (name === '@/utils/display-settings') return next(new URL('../src/utils/display-settings.ts', import.meta.url).href, context);
    return next(name, context);
  },
});
const {
  activateSettings, migrateProfileSettings, observeSettings, planDisplay, releaseSettings,
  saveDisplay, saveProfileLanguage, onDisplayUpload,
} = await import('../src/services/profile-settings.ts');
let active;
observeSettings(value => { active = value; });

test('upgrade recognises existing users once; next login does not inherit last user choices', async () => {
  storage.clear();
  storage.set('settings.display', JSON.stringify({ plainBackground: true, pinHomeChart: true }));
  storage.set('settings.language', 'ru');
  await migrateProfileSettings(async () => ['first', 'second']);
  await activateSettings('first');
  assert.equal(active.display.pinHomeChart, true);
  await saveProfileLanguage('fi');
  await saveDisplay('pinHomeChart', false);
  await releaseSettings();
  assert.equal(storage.get('settings.language'), 'fi');
  assert.deepEqual(JSON.parse(storage.get('settings.display')), { plainBackground: true });
  await migrateProfileSettings(async () => { throw Error('repeated migration'); });
  await activateSettings('second');
  assert.equal(active.language, 'ru');
  assert.equal(active.display.pinHomeChart, true);
  await activateSettings('new');
  assert.equal(active.display.plainBackground, false);
  assert.equal(active.language, null);
  await activateSettings('first');
  assert.equal(active.language, 'fi');
  assert.equal(active.display.pinHomeChart, false);
});

test('two devices share only display fields; offline edits survive delayed responses and relaunch', async () => {
  storage.clear();
  let wakes = 0;
  const stop = onDisplayUpload(() => wakes++);
  await activateSettings('phone');
  await saveDisplay('pinAnalyticsChart', true);
  await saveProfileLanguage('vi');
  assert.equal(wakes, 0);
  await saveDisplay('sectorOrder', 'amountAscending');
  await saveDisplay('plainBackground', true);
  assert.equal(wakes, 2);
  await releaseSettings();
  await activateSettings('phone');
  const first = await planDisplay('phone', { 'display:plainBackground': false });
  assert.deepEqual(first.patch, { 'display:sectorOrder': 'amountAscending', 'display:plainBackground': true });
  await saveDisplay('plainBackground', false);
  await first.confirm(first.patch);
  const retry = await planDisplay('phone', first.patch);
  assert.deepEqual(retry.patch, { 'display:plainBackground': false });
  const remote = { ...first.patch, ...retry.patch };
  await retry.confirm(remote);
  await activateSettings('tablet');
  const download = await planDisplay('tablet', remote);
  assert.deepEqual(download.patch, {});
  await download.confirm(remote);
  assert.equal(active.display.sectorOrder, 'amountAscending');
  assert.equal(active.display.pinAnalyticsChart, false);
  assert.equal(active.language, null);
  await activateSettings('phone');
  assert.equal(active.display.pinAnalyticsChart, true);
  assert.equal(active.language, 'vi');
  assert.equal(active.display.plainBackground, false);
  stop();
});

test('a late response cannot overwrite another profile or the login background', async () => {
  storage.clear();
  await activateSettings('a');
  const plan = await planDisplay('a', {});
  await releaseSettings();
  await activateSettings('b');
  assert.equal(await planDisplay('a', {}), undefined);
  await plan.confirm({ 'display:plainBackground': true });
  assert.equal(active.display.plainBackground, false);
  assert.equal(JSON.parse(storage.get('settings.display')).plainBackground, false);
});

test('migration includes signed-out profiles and erasing 1 preserves 11', async () => {
  storage.clear();
  await releaseSettings();
  globalThis.settingsVault = { active: { user: { userId: '1', username: 'test' }, token: null },
    pending: [], receipts: { '11': 'receipt' } };
  const auth = await import('../src/api/api-auth.ts');
  storage.set('settings.language', 'es');
  await migrateProfileSettings(auth.knownSettingsProfiles);
  const a = await auth.profileDatabaseName('1');
  const b = await auth.profileDatabaseName('11');
  assert.ok(storage.has('settings.profile.' + a));
  await auth.scheduleErasure(a);
  await auth.finishErasure();
  assert.ok(!storage.has('settings.profile.' + a));
  await activateSettings(b);
  assert.equal(active.language, 'es');
});

test('rapid appearance changes preserve independent switches after reopening', async () => {
  await activateSettings('switches');
  await Promise.all([
    saveDisplay('plainBackground', true),
    saveDisplay('pinHomeChart', true),
    saveDisplay('pinAnalyticsChart', true),
    saveDisplay('pinHomeChart', false),
  ]);
  await releaseSettings();
  await activateSettings('switches');
  assert.equal(active.display.plainBackground, true);
  assert.equal(active.display.pinHomeChart, false);
  assert.equal(active.display.pinAnalyticsChart, true);
});
