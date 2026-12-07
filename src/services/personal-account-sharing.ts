import { randomUUID } from 'expo-crypto';

import { closePersonalShare, openPersonalShare, saveSharedBalanceVisibility, sharedAccounts } from '@/api/api-groups';
import type { Account } from '@/models/account';

export type ShareSelection = Readonly<Record<string, { revealHistory: boolean; showBalance: boolean }>>;

export type BulkShareSettings = { granted: boolean; showBalance: boolean; revealHistory: boolean };

export const defaultBulkShareSettings: BulkShareSettings = { granted: false, showBalance: true, revealHistory: false };

export function bulkShareStorageKey(userId: string, groupId: number) {
  return `bulk-share.${userId}.${groupId}`;
}

export function reconcileBulkShareSettings(previous: BulkShareSettings, rows: readonly BulkShareSettings[]): BulkShareSettings {
  const active = rows.filter((row) => row.granted);
  const next = { ...previous };
  for (const key of Object.keys(defaultBulkShareSettings) as (keyof BulkShareSettings)[]) {
    const relevant = key === 'granted' ? rows : active;
    if (relevant.length && relevant.every((row) => row[key] === relevant[0][key])) next[key] = relevant[0][key];
  }
  return next;
}

export async function savePersonalShares(
  groupId: number, userId: string, accounts: readonly Account[], selection: ShareSelection,
  headers: Record<string, string>, commands: Map<string, string>,
) {
  const shares = (await sharedAccounts(groupId)).filter((share) => String(share.ownerId) === userId);
  const existing = new Map(shares.map((share) => [share.accountSyncId, share]));
  const failed: Account[] = [];
  for (const account of accounts) {
    if (!Object.hasOwn(selection, account.syncId)) continue;
    const share = existing.get(account.syncId);
    const { revealHistory, showBalance } = selection[account.syncId];
    try {
      if (share?.active && (!revealHistory || share.revealedAllInCurrentPeriod)) {
        if (showBalance !== (share.showBalance ?? true)) {
          await saveSharedBalanceVisibility(groupId, share.id, showBalance, headers);
        }
        continue;
      }
      if (account.serverId === null) {
        failed.push(account);
        continue;
      }
      const key = JSON.stringify(['open', groupId, account.serverId, share?.version, revealHistory, showBalance]);
      const id = commands.get(key) ?? randomUUID();
      commands.set(key, id);
      await openPersonalShare(groupId, account.serverId, id, share?.version ?? null, revealHistory, showBalance, headers);
      commands.delete(key);
    } catch {
      failed.push(account);
    }
  }
  return failed;
}

export async function revokePersonalShare(groupId: number, shareId: number, headers: Record<string, string>, commands: Map<string, string>) {
  const key = JSON.stringify(['close', groupId, shareId]);
  const id = commands.get(key) ?? randomUUID();
  commands.set(key, id);
  await closePersonalShare(groupId, shareId, id, headers);
  commands.delete(key);
}
