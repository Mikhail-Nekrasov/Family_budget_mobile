import AsyncStorage from '@react-native-async-storage/async-storage';
import { readDisplaySettings, sectorOrders, type Preferences } from '@/utils/display-settings';

const legacyDisplay = 'settings.display';
const legacyLanguage = 'settings.language';
const migrated = 'settings.profiles.v1';
const key = (database: string) => 'settings.profile.' + database;
const shared = ['plainBackground', 'sectorOrder'] as const;
type Shared = typeof shared[number];
type Stored = {
  display: Preferences;
  language: string | null;
  pending: Partial<Record<Shared, boolean>>;
};
type Scope = { database: string; value: Stored };

let current: Scope | undefined;
const listeners = new Set<(value: Stored) => void>();
const uploads = new Set<() => void>();
let tail = Promise.resolve();
function serialize<T>(work: () => Promise<T>) {
  const operation = tail.then(work);
  tail = operation.then(() => undefined, () => undefined);
  return operation;
}

export function observeSettings(listener: (value: Stored) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function onDisplayUpload(wake: () => void) {
  uploads.add(wake);
  return () => { uploads.delete(wake); };
}

function safeDisplay(raw: string | null) {
  try { return readDisplaySettings(raw); } catch { return readDisplaySettings(null); }
}

// Capture only profiles already present before the first login on this version.
// Never seed a new user from the last person's sign-in screen.
export async function migrateProfileSettings(known: () => Promise<string[]>) {
  if (await AsyncStorage.getItem(migrated)) return;
  const [databases, raw, language] = await Promise.all([
    known(), AsyncStorage.getItem(legacyDisplay), AsyncStorage.getItem(legacyLanguage),
  ]);
  const value = { display: safeDisplay(raw), language, pending: {} };
  for (const database of new Set(databases)) {
    if (await AsyncStorage.getItem(key(database)) === null) {
      await AsyncStorage.setItem(key(database), JSON.stringify(value));
    }
  }
  await AsyncStorage.setItem(migrated, '1');
}

async function rememberLogin(value: Stored) {
  // The sign-in screen has no profile id, chart pins or pending operations.
  await AsyncStorage.setItem(legacyDisplay, JSON.stringify({ plainBackground: value.display.plainBackground }));
  if (value.language) await AsyncStorage.setItem(legacyLanguage, value.language);
  else await AsyncStorage.removeItem(legacyLanguage);
}

export function activateSettings(database: string) {
  return serialize(async () => {
    const raw = await AsyncStorage.getItem(key(database));
    let data;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    const value: Stored = {
      display: readDisplaySettings(JSON.stringify(data?.display ?? {})),
      language: typeof data?.language === 'string' ? data.language : null,
      pending: data?.pending ?? {},
    };
    await rememberLogin(value).catch(() => undefined);
    current = { database, value };
    listeners.forEach(listener => listener(value));
  });
}

export function releaseSettings() {
  current = undefined;
  return tail;
}

async function commit(scope: Scope, value: Stored) {
  await AsyncStorage.setItem(key(scope.database), JSON.stringify(value));
  scope.value = value;
  if (current !== scope) return;
  listeners.forEach(listener => listener(value));
  await rememberLogin(value).catch(() => undefined);
}

export function saveProfileLanguage(language: string) {
  const scope = current;
  return serialize(async () => {
    if (!scope) return AsyncStorage.setItem(legacyLanguage, language);
    await commit(scope, { ...scope.value, language });
  });
}

export function saveDisplay<K extends keyof Preferences>(name: K, value: Preferences[K]) {
  const scope = current;
  return serialize(async () => {
    if (!scope) throw new Error('No active profile');
    const before = scope.value;
    const pending = { ...before.pending };
    const sync = name === 'plainBackground' || name === 'sectorOrder';
    if (name === 'plainBackground') pending.plainBackground = true;
    if (name === 'sectorOrder') pending.sectorOrder = true;
    await commit(scope, { ...before, display: { ...before.display, [name]: value }, pending });
    if (sync && scope === current) uploads.forEach(wake => wake());
  });
}

// Share only the two display fields. An offline edit takes priority for its own
// field. Re-read the server revision on 409 and preserve edits made in flight.
export async function planDisplay(database: string, remote: Record<string, unknown>) {
  await tail;
  const scope = current;
  if (!scope || scope.database !== database) return;
  const before = scope.value;
  const patch: Record<string, boolean | string> = {};
  for (const field of shared) {
    const name = 'display:' + field;
    if ((before.pending[field] || remote[name] === undefined) && remote[name] !== before.display[field]) {
      patch[name] = before.display[field];
    }
  }
  return {
    patch,
    confirm: (confirmed: Record<string, unknown>) => serialize(async () => {
      if (current !== scope) return;
      const latest = scope.value;
      const display = { ...latest.display };
      const pending = { ...latest.pending };
      for (const field of shared) {
        if (latest.display[field] !== before.display[field] || latest.pending[field] !== before.pending[field]) continue;
        const value = confirmed['display:' + field];
        if (field === 'plainBackground') {
          if (typeof value !== 'boolean') continue;
          display.plainBackground = value;
        } else {
          const order = sectorOrders.find(item => item === value);
          if (!order) continue;
          display.sectorOrder = order;
        }
        delete pending[field];
      }
      if (shared.some(field => display[field] !== latest.display[field] || pending[field] !== latest.pending[field])) {
        await commit(scope, { ...latest, display, pending });
      }
    }),
  };
}
