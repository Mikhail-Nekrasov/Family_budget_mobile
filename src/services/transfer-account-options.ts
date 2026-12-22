import type { SQLiteDatabase } from 'expo-sqlite';

import type { Account } from '@/models/account';
import type { TransferHistoryItem } from '@/models/transfer';
import { readGroupCache } from '@/services/group-snapshot-cache';

export async function readTransferAccountOptions(
  database: SQLiteDatabase, userId: string, transfer?: TransferHistoryItem,
) {
  const cache = await readGroupCache(database);
  const byGroup = new Map<number, { accounts: Account[]; ownedIds: Set<string>; sharedLocalIds: Set<string> }>();
  const ownOperation = !transfer || transfer.participant?.canEdit === true || String(transfer.authorId) === userId;
  for (const { source, snapshot, options, ownedPermissions } of cache?.groups ?? []) {
    const accounts: Account[] = [];
    const ownedIds = new Set<string>();
    const sharedLocalIds = new Set<string>();
    const groupId = source.group.id;
    for (const { account } of snapshot?.shares ?? []) {
      if (String(account.ownerId) === userId) {
        if (account.active) sharedLocalIds.add(account.accountSyncId);
        continue;
      }
      if (source.group.mode !== 'ACTIVE' || !account.active || account.accountId == null) continue;
      const rights = options?.[account.id]?.permissions;
      if (!(ownOperation ? rights?.ownOperations : rights?.otherOperations)) continue;
      accounts.push({
        syncId: account.accountSyncId, serverId: account.accountId, serverVersion: null,
        name: account.name, currencyCode: account.currencyCode, ownerId: account.ownerId,
        ownerUsername: account.ownerUsername, iconKey: account.iconKey ?? 'cash', iconColor: account.color ?? null,
        balanceMinor: 0, openingBalanceMinor: 0, balanceVisible: false,
        description: null, archivedAt: null, isHidden: 0,
      });
    }
    if (source.group.mode !== 'ACTIVE') continue;
    for (const account of snapshot?.accounts ?? []) {
      const rights = ownedPermissions?.[account.id];
      if (account.archivedAt || !(ownOperation ? rights?.ownOperations : rights?.otherOperations)) continue;
      ownedIds.add(account.syncId);
      accounts.push({ ...account, serverId: account.id, serverVersion: null, iconKey: account.iconKey ?? 'cash',
        iconColor: account.color, balanceMinor: 0, openingBalanceMinor: 0, balanceVisible: false,
        description: null, isHidden: 0 });
    }
    byGroup.set(groupId, { accounts, ownedIds, sharedLocalIds });
  }
  return { byGroup };
}
