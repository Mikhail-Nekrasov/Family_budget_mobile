import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { apiRequest } from './api-client';

export type AccountProfile = {
  userId: string; apple: boolean; appleOnly: boolean;
  email: string | null; registeredAt: string | null;
  groups: { id: number; name: string }[];
  devices: { id: string; name: string; current: boolean; lastSeen: string }[];
};

type Scope = {
  userId: string; key: string; profile?: AccountProfile; revision: number;
  pending?: Promise<AccountProfile>; loaded?: boolean;
};
let current: Scope | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function notify() { listeners.forEach(listener => listener()); }
export function useAccountProfile(userId?: string) {
  return useSyncExternalStore(subscribe, () => current?.userId === userId ? current?.profile : undefined);
}

const keyFor = (database: string) => 'account.v1.' + database;
let writes = Promise.resolve();
export function clearAccountProfile() {
  const prior = current;
  current = undefined;
  notify();
  if (prior) writes = writes.then(() => SecureStore.deleteItemAsync(prior.key)).catch(() => undefined);
}

export async function activateAccount(userId: string, database: string) {
  const scope: Scope = { userId, key: keyFor(database), revision: 0 };
  current = scope;
  notify();
  await writes;
  try {
    const saved = await SecureStore.getItemAsync(scope.key);
    if (!saved || scope !== current || scope.revision) return;
    const profile = JSON.parse(saved);
    if (profile.userId !== userId || typeof profile.apple !== 'boolean') return;
    scope.profile = { ...profile, devices: [], groups: [] };
    notify();
  } catch { /* A missing or unreadable cache must not lock the user out. */ }
}

export function hasAccountProfile(userId: string) {
  return current?.userId === userId && !!current.profile;
}

export function refreshAccount(userId: string, force = false): Promise<AccountProfile> {
  const scope = current;
  if (!scope || scope.userId !== userId) return Promise.reject(new Error('Account changed'));
  if (!force && scope.pending) return scope.pending;
  const revision = ++scope.revision;
  const request = apiRequest('/api/auth/security').then(data => {
    const profile = data as AccountProfile;
    if (scope !== current || profile?.userId !== userId || !Array.isArray(profile.devices) ||
        !Array.isArray(profile.groups)) throw new Error('Invalid account profile');
    if (revision !== scope.revision) return scope.pending ?? scope.profile ?? profile;
    scope.profile = profile;
    scope.loaded = true;
    notify();
    // Never persist device sessions or group membership in this presentation cache.
    const { email, registeredAt, apple, appleOnly } = profile;
    const value = JSON.stringify({ userId, email, registeredAt, apple, appleOnly });
    writes = writes.then(() => SecureStore.setItemAsync(scope.key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    })).catch(() => undefined);
    return profile;
  }).finally(() => { if (scope.revision === revision) scope.pending = undefined; });
  scope.pending = request;
  return request;
}

export function warmAccount(userId: string) {
  if (current?.userId !== userId || current.loaded) return Promise.resolve();
  return refreshAccount(userId).then(() => undefined, () => undefined);
}
