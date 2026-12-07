import type { GroupSnapshot } from '@/api/api-group-summary';
import type { Account } from '@/models/account';
import { currencyFractionDigits, parseAmountToMinor } from '@/utils/money';

export function accountsForOverview(personal: readonly Account[], snapshots: readonly GroupSnapshot[], includesPersonal: boolean) {
  const local = new Map(personal.map((account) => [account.syncId, account]));
  const result = includesPersonal ? new Map(local) : new Map<string, Account>();

  function include(id: string, name: string, currencyCode: string, iconKey: string | null,
    iconColor: string | null, archivedAt: string | null, balance: string | number, ownerUsername?: string, hidden = false) {
    if (result.has(id)) return;
    const balanceMinor = parseAmountToMinor(String(balance), currencyFractionDigits(currencyCode));
    result.set(id, {
      syncId: id, name, ownerUsername, currencyCode, iconKey: iconKey ?? 'cash', iconColor, archivedAt,
      balanceMinor: balanceMinor ?? Number.NaN, openingBalanceMinor: 0,
      isHidden: local.get(id)?.isHidden ?? (hidden ? 1 : 0), serverId: null, serverVersion: null, description: null,
    });
  }

  for (const snapshot of snapshots) {
    for (const account of snapshot.accounts) {
      include(account.syncId, account.name, account.currencyCode, account.iconKey, account.color,
        account.archivedAt, account.balance);
    }
    for (const { account } of snapshot.shares) {
      if (!account.active) continue;
      if (!account.balanceVisible || account.balance == null) {
        const own = local.get(account.accountSyncId);
        if (own && !result.has(own.syncId)) result.set(own.syncId, own);
        continue;
      }
      include(account.accountSyncId, account.name, account.currencyCode, account.iconKey, account.color ?? null, account.display?.archivedAt ?? null, account.balance, account.ownerUsername, account.display?.hidden);
    }
  }

  return [...result.values()];
}

export function countUndisclosedBalances(snapshots: readonly GroupSnapshot[], accounts: readonly Account[]) {
  const available = new Set(accounts.map((account) => account.syncId));
  return new Set(snapshots.flatMap(({ shares }) => shares.flatMap(({ account }) =>
    account.active && account.showBalance === false && !available.has(account.accountSyncId)
      ? [account.accountSyncId] : []))).size;
}
