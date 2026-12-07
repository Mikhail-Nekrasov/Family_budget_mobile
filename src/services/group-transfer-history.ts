import type { GroupSnapshot } from '@/api/api-group-summary';
import type { TransferHistoryItem } from '@/models/transfer';
import { currencyFractionDigits, parseAmountToMinor } from '@/utils/money';

type Leg = { accountSyncId: string; name: string; currencyCode: string; amount: number | string };
type Source = { syncId: string; dateTime: string; description: string | null;
  createdByUserId?: number | null; createdByUsername?: string | null };

export function mergeGroupTransfers(local: TransferHistoryItem[], snapshots: GroupSnapshot[],
  filter: { from?: string; to?: string; accountIds: readonly string[] }) {
  const personal = new Set(local.map((item) => item.syncId));
  const result = new Map(local.map((item) => [item.syncId, item]));

  for (const snapshot of snapshots) {
    const accounts = new Map(snapshot.accounts.map((item) => [item.id, item]));
    const decorations = new Map(snapshot.accounts.map((item) => [item.syncId, item]));
    const names = new Map(snapshot.members?.map((item) => [item.userId, item.username]));
    for (const { account } of snapshot.shares) names.set(account.ownerId, account.ownerUsername);

    function add(source: Source, from: Leg, to: Leg) {
      const authorId = source.createdByUserId;
      const authorName = source.createdByUsername ?? (authorId == null ? undefined : names.get(authorId));
      const existing = result.get(source.syncId);
      if (existing && !existing.disclosedDirection) {
        if (existing.authorName == null && authorName) result.set(source.syncId, { ...existing, authorId, authorName });
        return;
      }
      const dateTime = source.dateTime.slice(0, 19);
      if ((filter.from && filter.from > dateTime) || (filter.to && filter.to <= dateTime)) return;
      if (filter.accountIds.length && !filter.accountIds.includes(from.accountSyncId)
        && !filter.accountIds.includes(to.accountSyncId)) return;
      const amountMinor = parseAmountToMinor(String(from.amount), currencyFractionDigits(from.currencyCode));
      const targetAmountMinor = parseAmountToMinor(String(to.amount), currencyFractionDigits(to.currencyCode));
      if (amountMinor === null || targetAmountMinor === null) return;
      const fromAccount = decorations.get(from.accountSyncId);
      const toAccount = decorations.get(to.accountSyncId);
      result.set(source.syncId, {
        syncId: source.syncId, dateTime, description: source.description, authorId, authorName,
        fromAccountSyncId: from.accountSyncId, fromName: from.name,
        fromIconKey: fromAccount?.iconKey ?? 'cash', fromIconColor: fromAccount?.color ?? null,
        fromArchivedAt: fromAccount?.archivedAt ?? null,
        toAccountSyncId: to.accountSyncId, toName: to.name,
        toIconKey: toAccount?.iconKey ?? 'cash', toIconColor: toAccount?.color ?? null,
        toArchivedAt: toAccount?.archivedAt ?? null,
        amountMinor, targetAmountMinor, sourceCurrencyCode: from.currencyCode, targetCurrencyCode: to.currencyCode,
      });
    }

    for (const transfer of snapshot.transfers ?? []) {
      const from = accounts.get(transfer.fromAccountId);
      const to = accounts.get(transfer.toAccountId);
      if (!from || !to) continue;
      add(transfer, { ...from, accountSyncId: from.syncId, amount: transfer.amount },
        { ...to, accountSyncId: to.syncId, amount: transfer.targetAmount });
    }
    for (const transfer of snapshot.crossBudgetTransfers ?? []) {
      if (transfer.deleted) continue;
      const from = transfer.legs.find((leg) => leg.direction === 'OUTGOING' && !leg.deleted);
      const to = transfer.legs.find((leg) => leg.direction === 'INCOMING' && !leg.deleted);
      if (from && to) add(transfer, from, to);
    }
    for (const { account, operations } of snapshot.shares) {
      for (const { entityType, syncId, data, deleted } of operations) {
        if (entityType !== 'TRANSFER' || deleted || !data) continue;
        const item = result.get(syncId);
        const authorId = data.createdByUserId;
        const authorName = authorId == null ? undefined : names.get(authorId);
        if (item) {
          if (authorName) result.set(syncId, { ...item, authorId, authorName });
          continue;
        }
        const dateTime = data.dateTime.slice(0, 19);
        if ((filter.from && filter.from > dateTime) || (filter.to && filter.to <= dateTime)) continue;
        if (filter.accountIds.length && !filter.accountIds.includes(account.accountSyncId)) continue;
        if (!data.direction) continue;
        const amount = parseAmountToMinor(String(data.amount), currencyFractionDigits(account.currencyCode));
        if (amount === null) continue;
        const outgoing = data.direction === 'OUTGOING';
        result.set(syncId, {
          syncId, dateTime, description: data.description, authorId, authorName, disclosedDirection: data.direction,
          fromAccountSyncId: outgoing ? account.accountSyncId : '', fromName: outgoing ? account.name : '',
          fromIconKey: outgoing ? (account.iconKey ?? 'cash') : 'cash', fromIconColor: null, fromArchivedAt: null,
          toAccountSyncId: outgoing ? '' : account.accountSyncId, toName: outgoing ? '' : account.name,
          toIconKey: outgoing ? 'cash' : (account.iconKey ?? 'cash'), toIconColor: null, toArchivedAt: null,
          amountMinor: outgoing ? amount : 0, targetAmountMinor: outgoing ? 0 : amount,
          sourceCurrencyCode: account.currencyCode, targetCurrencyCode: account.currencyCode,
        });
      }
    }
  }

  return { personal, transfers: [...result.values()].sort((a, b) => b.dateTime.localeCompare(a.dateTime)) };
}
