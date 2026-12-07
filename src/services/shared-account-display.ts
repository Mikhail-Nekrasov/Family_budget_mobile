import AsyncStorage from '@react-native-async-storage/async-storage';

import { updateSharedAccountDisplay, type SharedAccount } from '@/api/api-groups';

export type SharedAccountDisplay = { hidden: boolean; archivedAt: string | null };

export async function importLocalSharedAccountDisplay(
  userId: string,
  groups: { groupId: number; accounts: readonly SharedAccount[] }[],
  headers: Record<string, string>,
) {
  const local = await AsyncStorage.getItem(`shared-account-display.${userId}`)
    .then((value) => value ? JSON.parse(value) as Record<string, SharedAccountDisplay> : {})
    .catch(() => ({} as Record<string, SharedAccountDisplay>));
  const result = new Map<string, SharedAccountDisplay>();
  for (const { accounts } of groups) {
    for (const account of accounts) {
      if (account.display) result.set(account.accountSyncId, account.display);
    }
  }

  for (const { groupId, accounts } of groups) {
    for (const account of accounts) {
      const previous = local[account.accountSyncId];
      if (!previous || !account.active || String(account.ownerId) === userId || result.has(account.accountSyncId)) continue;
      const saved = await updateSharedAccountDisplay(groupId, account.id, previous.hidden,
        previous.archivedAt !== null, headers, true).catch(() => undefined);
      if (saved) result.set(account.accountSyncId, saved);
    }
  }
  return result;
}
