import AsyncStorage from '@react-native-async-storage/async-storage';
import { deleteDatabaseAsync } from 'expo-sqlite';
import { modelName } from 'expo-device';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { apiRequest } from '@/api/api-client';
import { ApiError } from '@/api/api-error';
import { API_BASE_URL } from '@/config/api';

const scope = String(API_BASE_URL).split('').map(
  (character) => character.charCodeAt(0).toString(16).padStart(4, '0'),
).join('');
const key = `budget-profile.v1.${scope}`;
const legacyKey = `mobile-refresh.${scope}`;
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const installationKey = `budget-installation.v1.${scope}`;
let pendingInstallation: Promise<string> | undefined;

async function readOrCreateInstallation(): Promise<string> {
  const saved = await SecureStore.getItemAsync(installationKey, options);
  if (saved && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(saved)) return saved;
  const id = randomUUID();
  await SecureStore.setItemAsync(installationKey, id, options);
  return id;
}

function installationId(): Promise<string> {
  pendingInstallation ??= readOrCreateInstallation().catch(error => {
    pendingInstallation = undefined;
    throw error;
  });
  return pendingInstallation;
}

export type AuthUser = { userId: string; username: string };
export type LocalProfile = { appleUser?: string; user: AuthUser; token: string | null };
type Vault = { receipts?: Record<string, string>; erase?: string; active: LocalProfile | null; pending: string[] };

function parseUser(data: unknown): AuthUser {
  if (typeof data !== 'object' || data === null ||
      !('userId' in data) || typeof data.userId !== 'string' || !/^[1-9][0-9]*$/.test(data.userId) ||
      !('username' in data) || typeof data.username !== 'string') {
    throw new Error('Invalid user response');
  }
  return { userId: data.userId, username: data.username };
}

async function readVault(): Promise<Vault> {
  const saved = await SecureStore.getItemAsync(key, options);
  if (!saved) return { active: null, pending: [] };
  const vault = JSON.parse(saved) as Vault;
  if (vault.active) parseUser(vault.active.user);
  return vault;
}

async function saveVault(vault: Vault) {
  await SecureStore.setItemAsync(key, JSON.stringify(vault), options);
}

function requireSecureApi() {
  if (!API_BASE_URL.startsWith('https://')) throw new Error('Sign-in requires HTTPS');
}

export async function csrfHeaders(): Promise<Record<string, string>> {
  const data = await apiRequest('/api/auth/csrf');
  if (typeof data !== 'object' || data === null ||
      !('headerName' in data) || typeof data.headerName !== 'string' ||
      !('token' in data) || typeof data.token !== 'string') {
    throw new Error('Invalid CSRF response');
  }
  return { [data.headerName]: data.token };
}

export async function requestRegistrationCode(email: string): Promise<string> {
  requireSecureApi();
  const data = await apiRequest('/api/auth/email/register/code', {
    method: 'POST',
    headers: await csrfHeaders(),
    body: JSON.stringify({ email }),
  });
  if (typeof data !== 'object' || data === null || !('challengeId' in data) ||
      typeof data.challengeId !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.challengeId)) {
    throw new Error('Invalid registration challenge response');
  }
  return data.challengeId;
}

export async function verifyRegistrationCode(input: {
  email: string; challengeId: string; code: string;
}): Promise<string> {
  requireSecureApi();
  const data = await apiRequest('/api/auth/email/register/verify', {
    method: 'POST', headers: await csrfHeaders(), body: JSON.stringify(input),
  });
  if (typeof data !== 'object' || data === null || !('verificationToken' in data) ||
      typeof data.verificationToken !== 'string') throw new Error('Invalid email verification response');
  return data.verificationToken;
}

export async function confirmRegistration(input: {
  email: string; verificationToken: string;
  username: string; password: string; passwordConfirm: string;
}): Promise<void> {
  requireSecureApi();
  await apiRequest('/api/auth/email/register/complete', {
    method: 'POST',
    headers: { ...await csrfHeaders(), 'X-Installation-Id': await installationId() },
    body: JSON.stringify(input),
  });
}

export async function readLocalProfile(): Promise<LocalProfile | null> {
  return (await readVault()).active;
}

async function currentUser() {
  return parseUser(await apiRequest('/api/auth/me'));
}

let vaultTail: Promise<unknown> = Promise.resolve();

function updateVault(update: (vault: Vault) => Vault): Promise<void> {
  const next = vaultTail.then(async () => {
    const current = await readVault();
    const nextVault = update(current);
    // Keep only a non-login digest when a device is signed out or its token expires.
    const previous = current.active;
    if (previous?.token && nextVault.active?.token !== previous.token && !nextVault.erase) {
      const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, previous.token);
      nextVault.receipts = { ...nextVault.receipts, [previous.user.userId]: digest };
    }
    await saveVault(nextVault);
  });
  vaultTail = next.catch(() => undefined);
  return next;
}

export async function restoreProfile(expectedUserId?: string): Promise<AuthUser | null> {
  const vault = await readVault();
  if (!vault.active?.token || (expectedUserId !== undefined && vault.active.user.userId !== expectedUserId)) return null;
  requireSecureApi();
  try {
    await apiRequest('/api/auth/mobile/restore', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: vault.active.token }),
    });
    const user = await currentUser();
    if (user.userId !== vault.active.user.userId) {
      await clearMatchingProfileToken(vault.active);
      return null;
    }
    return user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      await clearMatchingProfileToken(vault.active);
      return null;
    }
    throw error;
  }
}

export async function ensureProfileSession(userId: string): Promise<AuthUser | null> {
  const local = await readLocalProfile();
  if (!local?.token || local.user.userId !== userId) return null;
  requireSecureApi();

  try {
    const user = await currentUser();
    if (user.userId === userId) return user;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
  }
  return restoreProfile(userId);
}

export async function openBudgetSession(userId: string): Promise<Record<string, string>> {
  const user = await ensureProfileSession(userId);
  if (user?.userId !== userId) {
    throw new ApiError(401, 'The local budget profile could not be authenticated');
  }
  return csrfHeaders();
}

function clearMatchingProfileToken(profile: LocalProfile) {
  return updateVault((vault) => {
    if (vault.active?.user.userId !== profile.user.userId ||
        vault.active?.token !== profile.token) return vault;
    return { ...vault, active: { ...vault.active, token: null } };
  });
}

export async function logIn(identifier: string, password: string, byEmail = false): Promise<AuthUser> {
  requireSecureApi();
  await apiRequest(byEmail ? '/api/auth/email/login' : '/api/auth/login', {
    method: 'POST',
    headers: {
      ...await csrfHeaders(),
      'Content-Type': byEmail ? 'application/json' : 'application/x-www-form-urlencoded',
    },
    body: byEmail ? JSON.stringify({ email: identifier, password })
      : new URLSearchParams({ username: identifier, password }).toString(),
  });
  return saveLogin();
}

export async function appleLogin(details?: { username?: string; password?: string }) {
  requireSecureApi();
  const headers = await csrfHeaders();
  const body = details ?? await (await import('./apple')).appleCredential(headers);
  if (!body) return null;
  const result = await apiRequest('/api/auth/apple/' + (details ? 'complete' : 'sign-in'), {
    method: 'POST', headers: { ...headers, 'X-Installation-Id': await installationId() }, body: JSON.stringify(body),
  });
  if (!result || typeof result !== 'object' || !('step' in result)) throw new Error('Invalid Apple response');
  if (result.step === 'register' || result.step === 'link') return result.step;
  if (result.step !== 'signedIn') throw new Error('Unexpected Apple step');
  return saveLogin('appleUser' in result && typeof result.appleUser === 'string' ? result.appleUser : undefined);
}

async function saveLogin(appleUser?: string) {
  const user = await currentUser();
  const vault = await readVault();
  if (vault.active && user.userId !== vault.active.user.userId) {
    throw new Error('Sign in with the same profile or sign out first');
  }

  const data = await apiRequest('/api/auth/mobile/token', {
    method: 'POST',
    headers: {
      ...await csrfHeaders(),
      'X-Installation-Id': await installationId(),
      'X-Device-Name': (modelName || 'Mobile').replace(/[^ -~]/g, '').slice(0, 100),
    },
  });
  if (typeof data !== 'object' || data === null ||
      !('refreshToken' in data) || typeof data.refreshToken !== 'string') {
    throw new Error('Invalid mobile token response');
  }
  const legacy = await SecureStore.getItemAsync(legacyKey, options);
  const refreshToken = data.refreshToken;
  await updateVault((latest) => ({
    ...latest,
    active: { user, token: refreshToken, appleUser },
    pending: [...new Set([...latest.pending, latest.active?.token, legacy].filter(
      (token): token is string => Boolean(token) && token !== refreshToken,
    ))],
  }));
  await SecureStore.deleteItemAsync(legacyKey, options).catch(() => undefined);
  return user;
}

export async function lockLocalProfile(): Promise<void> {
  await updateVault((vault) => {
    const token = vault.active?.token;
    return {
      ...vault,
      active: null,
      pending: token ? [...new Set([...vault.pending, token])] : vault.pending,
    };
  });
}

export async function flushPendingRevocations(): Promise<void> {
  const vault = await readVault();
  if (vault.pending.length === 0) return;
  requireSecureApi();
  for (const refreshToken of vault.pending) {
    await apiRequest('/api/auth/mobile/revoke', {
      method: 'POST',
      credentials: 'omit',
      body: JSON.stringify({ refreshToken }),
    });
    await updateVault((latest) => ({ ...latest, pending: latest.pending.filter((token) => token !== refreshToken) }));
  }
}

export async function closeServerSession(): Promise<void> {
  requireSecureApi();
  await apiRequest('/api/auth/logout', { method: 'POST', headers: await csrfHeaders() });
}

export async function profileDatabaseName(userId: string): Promise<string> {
  const hostKey = await digestStringAsync(CryptoDigestAlgorithm.SHA256, API_BASE_URL);
  return `family-budget-${hostKey}-user-${userId}.db`;
}

export async function recover(step: 'code' | 'verify' | 'finish', body: Record<string, string>) {
  requireSecureApi();
  const data = await apiRequest('/api/auth/recovery/' + step, {
    method: 'POST', headers: await csrfHeaders(), body: JSON.stringify(body),
  });
  if (step === 'finish') return true;
  if (typeof data !== 'string') throw new Error('Invalid challenge');
  return data;
}

export async function knownSettingsProfiles() {
  const vault = await readVault();
  const ids = new Set(Object.keys(vault.receipts ?? {}));
  if (vault.active) ids.add(vault.active.user.userId);
  return Promise.all([...ids].map(profileDatabaseName));
}

async function removeProfileData(name: string) {
  const id = /-user-(.+)\.db$/.exec(name)?.[1];
  if (!id || await profileDatabaseName(id) !== name) throw new Error('Unexpected profile database');
  const keys = new Set([
    `settings.profile.${name}`,
    `shared-account-display.${id}`, `first-account-offered.${id}`,
    `group-summary.personal.${id}`, `pending-mail-language.${API_BASE_URL}.${id}`,
  ]);
  const owned = (await AsyncStorage.getAllKeys()).filter(k => keys.has(k) || k.startsWith(`bulk-share.${id}.`));
  if (owned.length) await AsyncStorage.multiRemove(owned);
  await deleteDatabaseAsync(name);
  await updateVault(vault => {
    const receipts = { ...vault.receipts };
    delete receipts[id];
    return { ...vault, receipts, erase: vault.erase === name ? undefined : vault.erase };
  });
}

// Never erase on a timeout, a 401 or an unrecognised response.
export async function checkErasedProfiles(stillCurrent: () => boolean) {
  const vault = await readVault();
  const receipts = Object.entries(vault.receipts ?? {});
  for (const [id, digest] of receipts) {
    if (!stillCurrent()) return;
    if (vault.active?.user.userId === id && vault.active.token) continue;
    requireSecureApi();
    const erased = await apiRequest('/api/auth/mobile/erased', {
      method: 'POST', credentials: 'omit', body: JSON.stringify({ digest }),
    });
    if (erased !== true) continue;
    const latest = await readVault();
    if (!stillCurrent() || latest.receipts?.[id] !== digest) return;
    if (latest.active?.user.userId === id) return id;
    await removeProfileData(await profileDatabaseName(id));
  }
}

export async function scheduleErasure(name: string) {
  await updateVault(vault => ({ ...vault, active: null, erase: name }));
}

// Persist before unlinking, including when SQLiteProvider is still closing.
export async function finishErasure() {
  const name = (await readVault()).erase;
  if (!name) return;
  for (const delay of [100, 300, 800]) {
    await new Promise(resolve => setTimeout(resolve, delay));
    try {
      await removeProfileData(name);
      return;
    } catch (e) {
      if (delay === 800) throw e;
    }
  }
}
