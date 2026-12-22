import type { GroupSnapshot } from '@/api/api-group-summary';
import type { TransferHistoryItem } from '@/models/transfer';
import { currencyFractionDigits, parseAmountToMinor } from '@/utils/money';

type Leg = { accountSyncId: string; name: string; currencyCode: string; amount: number | string };
type Source = { syncId: string; dateTime: string; description: string | null;
  createdByUserId?: number | null; createdByUsername?: string | null };

export function mergeGroupTransfers(local: TransferHistoryItem[], snapshots: GroupSnapshot[],
  filter: { from?: string; to?: string; accountIds: readonly string[] }) {
  const personal = new Set(local.filter((item) => !item.disclosedDirection).map((item) => item.syncId));
  const result = new Map(local.map((item) => [item.syncId, item]));

  for (const snapshot of snapshots) {
    const accounts = new Map(snapshot.accounts.map((item) => [item.id, item]));
    const decorations = new Map<string, { iconKey?: string | null; color?: string | null; archivedAt?: string | null }>(
      snapshot.accounts.map((item) => [item.syncId, item]),
    );
    for (const { account } of snapshot.shares) decorations.set(account.accountSyncId, account);
    const sharedIds = new Set(snapshot.shares.map(({ account }) => account.accountSyncId));
    const names = new Map(snapshot.members?.map((item) => [item.userId, item.username]));
    for (const { account } of snapshot.shares) names.set(account.ownerId, account.ownerUsername);

    function add(source: Source, from: Leg, to: Leg, version: number, entryId?: number) {
      const authorId = source.createdByUserId;
      const authorName = source.createdByUsername ?? (authorId == null ? undefined : names.get(authorId));
      const groupScope = snapshot.group?.mode === 'ACTIVE'
        && !(sharedIds.has(from.accountSyncId) && sharedIds.has(to.accountSyncId))
        ? { groupId: snapshot.group.id, version, entryId } : undefined;
      const existing = result.get(source.syncId);
      if (existing && !existing.disclosedDirection) {
        result.set(source.syncId, { ...existing, authorId: existing.authorId ?? authorId,
          authorName: existing.authorName ?? authorName, groupScope: existing.groupScope ?? groupScope });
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
        syncId: source.syncId, dateTime, description: source.description, authorId, authorName, groupScope,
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
        { ...to, accountSyncId: to.syncId, amount: transfer.targetAmount }, transfer.version, transfer.id);
    }
    for (const transfer of snapshot.crossBudgetTransfers ?? []) {
      if (transfer.deleted) continue;
      const from = transfer.legs.find((leg) => leg.direction === 'OUTGOING' && !leg.deleted);
      const to = transfer.legs.find((leg) => leg.direction === 'INCOMING' && !leg.deleted);
      if (from && to) add(transfer, from, to, transfer.version);
    }
    for (const { account, operations } of snapshot.shares) {
      for (const { entityType, syncId, data, deleted, sourceVersion } of operations) {
        if (entityType !== 'TRANSFER' || deleted || !data) continue;
        const item = result.get(syncId);
        const authorId = data.createdByUserId;
        const authorName = data.createdByUsername ?? (authorId == null ? undefined : names.get(authorId));
        const retained = data.retainedEditable && snapshot.group?.mode === 'ACTIVE' && sourceVersion != null && !personal.has(syncId)
          ? { groupId: snapshot.group.id, groupName: snapshot.group.name, shareId: account.id, version: sourceVersion,
            account: account.name + ' (' + account.currencyCode + ')',
            ...(data.direction === 'INCOMING' ? { targetAmount: String(data.amount) } : { amount: String(data.amount) }) }
          : undefined;
        if (item) {
          if (retained && item.retained?.groupId === retained.groupId && item.disclosedDirection
              && data.direction && item.disclosedDirection !== data.direction) {
            const minor = parseAmountToMinor(String(data.amount), currencyFractionDigits(account.currencyCode));
            if (minor === null) continue;
            const side = data.direction === 'OUTGOING'
              ? { fromAccountSyncId: account.accountSyncId, fromName: account.name, amountMinor: minor,
                fromIconKey: account.iconKey ?? 'cash', fromIconColor: account.color ?? null, sourceCurrencyCode: account.currencyCode }
              : { toAccountSyncId: account.accountSyncId, toName: account.name, targetAmountMinor: minor,
                toIconKey: account.iconKey ?? 'cash', toIconColor: account.color ?? null, targetCurrencyCode: account.currencyCode };
            result.set(syncId, { ...item, ...side, disclosedDirection: undefined,
              retained: { ...item.retained, ...retained } });
          } else if (authorName) result.set(syncId, { ...item, authorId, authorName });
          continue;
        }
        const dateTime = data.dateTime.slice(0, 19);
        if ((filter.from && filter.from > dateTime) || (filter.to && filter.to <= dateTime)) continue;
        if (filter.accountIds.length && !filter.accountIds.includes(account.accountSyncId)
          && !(retained && snapshot.shares.some((other) => filter.accountIds.includes(other.account.accountSyncId)
            && other.operations.some((op) => op.entityType === 'TRANSFER' && op.syncId === syncId && !op.deleted)))) continue;
        if (!data.direction) continue;
        const amount = parseAmountToMinor(String(data.amount), currencyFractionDigits(account.currencyCode));
        if (amount === null) continue;
        const outgoing = data.direction === 'OUTGOING';
        result.set(syncId, {
          syncId, retained, dateTime, description: data.description, authorId, authorName, disclosedDirection: data.direction,
          fromAccountSyncId: outgoing ? account.accountSyncId : '', fromName: outgoing ? account.name : '',
          fromIconKey: outgoing ? (account.iconKey ?? 'cash') : 'lockedAccount', fromIconColor: outgoing ? account.color ?? null : null, fromArchivedAt: null,
          toAccountSyncId: outgoing ? '' : account.accountSyncId, toName: outgoing ? '' : account.name,
          toIconKey: outgoing ? 'lockedAccount' : (account.iconKey ?? 'cash'), toIconColor: outgoing ? null : account.color ?? null, toArchivedAt: null,
          amountMinor: outgoing ? amount : 0, targetAmountMinor: outgoing ? 0 : amount,
          sourceCurrencyCode: account.currencyCode, targetCurrencyCode: account.currencyCode,
        });
      }
    }
  }

  return { personal, transfers: [...result.values()].sort((a, b) => b.dateTime.localeCompare(a.dateTime)) };
}
