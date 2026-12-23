import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '@/config/api';
import type { Language } from '@/i18n/languages';
import { apiRequest } from './api-client';
import { csrfHeaders } from './api-auth';

const storageKey = (userId: string) => 'pending-mail-language.' + API_BASE_URL + '.' + userId;
const pending = new Map<string, Promise<void>>();

// Serialize rapid selections. A failed request stays on disk until the next sync.
export function flushMailLanguage(userId: string, headers?: Record<string, string>) {
  const prior = pending.get(userId) ?? Promise.resolve();
  const task = prior.then(async () => {
    const key = storageKey(userId);
    const language = await AsyncStorage.getItem(key);
    if (!language) return;
    await apiRequest('/api/auth/security/language', {
      method: 'POST', headers: headers ?? await csrfHeaders(),
      body: JSON.stringify({ userId, language }),
    });
    if (await AsyncStorage.getItem(key) === language) await AsyncStorage.removeItem(key);
  }).catch(() => undefined);
  pending.set(userId, task);
  void task.then(() => { if (pending.get(userId) === task) pending.delete(userId); });
  return task;
}

export async function rememberMailLanguage(userId: string, language: Language) {
  await AsyncStorage.setItem(storageKey(userId), language);
  await flushMailLanguage(userId);
}
