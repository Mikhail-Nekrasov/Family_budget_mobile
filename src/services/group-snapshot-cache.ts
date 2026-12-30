import type { EntryType } from '@/models/entry-type';
import { publishBudgetMutation } from '@/database/budget-mutation';
import type { SQLiteDatabase } from 'expo-sqlite';

import { ApiError } from '@/api/api-error';
import { getGroupSnapshot, listGroupSources, type GroupSnapshot, type GroupSource } from '@/api/api-group-summary';
import { getGroupSubscriptionAccess, getMyOperationPermissions, listGroupInvitations, type OperationPermissions } from '@/api/api-groups';
import { listSharedEntryCategories, type SharedCategoryChoice } from '@/api/api-shared-entries';
import { importLocalSharedAccountDisplay } from '@/services/shared-account-display';

type EntryOptions = { unconfirmed?: boolean; categories: SharedCategoryChoice[]; permissions?: OperationPermissions };
type CachedGroup = { source: GroupSource; snapshot?: GroupSnapshot; options?: Record<number, EntryOptions>; ownedPermissions?: Record<number, OperationPermissions> };
type GroupCache = { groups: CachedGroup[]; eligible: boolean };

async function readStoredGroupCache(database: SQLiteDatabase): Promise<GroupCache | undefined> {
  const row = await database.getFirstAsync<{ payload: string }>('SELECT payload FROM group_snapshot_cache WHERE id = 1');
  return row ? JSON.parse(row.payload) as GroupCache : undefined;
}

const pendingSelections = new WeakMap<SQLiteDatabase, ReadonlyMap<number, boolean>>();

export async function readGroupCache(database: SQLiteDatabase) {
  const cache = await readStoredGroupCache(database);
  const pending = pendingSelections.get(database);
  if (!cache || !pending) return cache;
  return { ...cache, groups: cache.groups.map(({ source, ...item }) => ({
    ...item, source: { ...source, selectedInSummary: pending.get(source.group.id) ?? source.selectedInSummary },
  })) };
}

export function previewGroupSummarySelection(database: SQLiteDatabase, selected: ReadonlyMap<number, boolean>) {
  if (pendingSelections.has(database)) throw new Error('A summary selection is already being saved');
  pendingSelections.set(database, selected);
  publishBudgetMutation(database);
  return () => {
    pendingSelections.delete(database);
    publishBudgetMutation(database);
  };
}

/** Persist the acknowledged preference without downloading the group's financial data again. */
export async function writeGroupSummaryPreference(
  database: SQLiteDatabase,
  groupId: number,
  preference: 'showInPersonalBudget' | 'selectedInSummary',
  enabled: boolean,
) {
  await database.runAsync(`
    UPDATE group_snapshot_cache
    SET payload = json_set(payload, '$.groups[' || (
      SELECT key FROM json_each(payload, '$.groups')
      WHERE json_extract(value, '$.source.group.id') = ?
    ) || '].source.' || ?, json(?))
    WHERE id = 1 AND EXISTS (
      SELECT 1 FROM json_each(payload, '$.groups') WHERE json_extract(value, '$.source.group.id') = ?
    )
  `, groupId, preference, enabled ? 'true' : 'false', groupId);
}

export async function cacheGroupMode(database: SQLiteDatabase, group: GroupSource['group']) {
  await database.runAsync(`UPDATE group_snapshot_cache SET payload=json_set(payload,
    '$.groups[' || j.key || '].source.group', json(?),
    '$.groups[' || j.key || '].snapshot.group', json(?))
    FROM (SELECT key FROM group_snapshot_cache, json_each(payload,'$.groups')
      WHERE json_extract(value,'$.source.group.id')=?) j WHERE id=1`,
    JSON.stringify(group), JSON.stringify(group), group.id);
}

async function writeGroupCache(database: SQLiteDatabase, cache: GroupCache) {
  const result = await database.runAsync(
    'INSERT INTO group_snapshot_cache (id, payload) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload WHERE payload <> excluded.payload',
    JSON.stringify(cache),
  );
  return result.changes > 0;
}

/** Called within the authenticated budget synchronization session. */
export async function syncGroupCache(database: SQLiteDatabase, userId: string, headers: Record<string, string>) {
  const sources = await listGroupSources();
  const previous = await readStoredGroupCache(database);
  const oldGroups = new Map(previous?.groups.map((item) => [item.source.group.id, item]));
  const groups = sources.map((source): CachedGroup => ({ ...oldGroups.get(source.group.id), source }));
  // The membership list is authoritative even when a later snapshot request fails.
  let changed = await writeGroupCache(database, { groups, eligible: previous?.eligible ?? true });
  const denied = new Set<number>();
  const fresh: { groupId: number; snapshot: GroupSnapshot }[] = [];
  const positions = new Map(groups.map((item, index) => [item.source.group.id, index]));
  async function refresh(item: CachedGroup) {
    const groupId = item.source.group.id;
    try {
      const snapshot = await getGroupSnapshot(groupId);
      fresh.push({ groupId, snapshot });
      const pendingRights = new Map<number, Promise<OperationPermissions | undefined>>();
      function permissionsFor(id: number) {
        const previousRequest = pendingRights.get(id);
        if (previousRequest) return previousRequest;
        const request = getMyOperationPermissions(groupId, id).catch(() => undefined);
        pendingRights.set(id, request);
        return request;
      }
      const options: Record<number, EntryOptions> = {};
      for (const { account } of snapshot.shares) {
        const [categories, permissions] = await Promise.all([
          listSharedEntryCategories({ groupId, shareId: account.id }).catch(() => undefined),
          account.active && account.accountId != null
            ? permissionsFor(account.accountId) : undefined,
        ]);
        const previousOptions = item.options?.[account.id];
        options[account.id] = {
          categories: categories ?? previousOptions?.categories ?? [],
          permissions: account.active ? permissions ?? previousOptions?.permissions : undefined,
          unconfirmed: !categories || !permissions,
        };
      }
      item.options = options;
      const ownedPermissions: Record<number, OperationPermissions> = {};
      if (item.source.group.mode === 'ACTIVE') {
        for (const account of snapshot.accounts) {
          if (account.archivedAt) continue;
          const rights = await permissionsFor(account.id);
          if (rights) ownedPermissions[account.id] = rights;
        }
      }
      item.ownedPermissions = ownedPermissions;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) denied.add(groupId);
      else if (__DEV__) console.warn('[BudgetSync] Group snapshot refresh failed');
    }
  }

  let next = 0;
  async function worker() {
    while (next < groups.length) await refresh(groups[next++]);
  }
  await Promise.all(Array.from({ length: Math.min(3, groups.length) }, worker));
  fresh.sort((a, b) => positions.get(a.groupId)! - positions.get(b.groupId)!);
  const preferences = await importLocalSharedAccountDisplay(userId, fresh.map(({ groupId, snapshot }) => ({
    groupId, accounts: snapshot.shares.map(({ account }) => account),
  })), headers);
  const snapshots = new Map(fresh.map(({ groupId, snapshot }) => [groupId, {
    ...snapshot,
    shares: snapshot.shares.map((share) => ({
      ...share, account: { ...share.account, display: preferences.get(share.account.accountSyncId) },
    })),
  }]));
  let eligible = true;
  if (groups.length === 0) {
    const subscription = await getGroupSubscriptionAccess().catch(() => undefined);
    eligible = subscription?.canCreateGroups !== false
      || (await listGroupInvitations().catch(() => undefined))?.length !== 0;
  }
  changed = await writeGroupCache(database, {
    eligible,
    groups: groups.filter(({ source }) => !denied.has(source.group.id)).map(({ source, snapshot, options, ownedPermissions }) => ({
      source, snapshot: snapshots.get(source.group.id) ?? snapshot, options, ownedPermissions,
    })),
  }) || changed;
  return changed;
}


export function listWritableSharedEntryAccounts(cache: GroupCache | undefined, userId: string, type: EntryType, own = true) {
  return (cache?.groups ?? []).flatMap(({ source, snapshot, options }) => {
    if (source.group.mode !== 'ACTIVE') return [];
    return (snapshot?.shares ?? []).flatMap(({ account }) => {
      const access = options?.[account.id];
      if (!account.active || account.accountId == null || !access || !(own ? access.permissions?.ownOperations : access.permissions?.otherOperations)
          || String(account.ownerId) === userId) return [];
      const categories = access.categories.filter((category) => category.type === type);
      return categories.length ? [{ groupId: source.group.id, account, categories, unconfirmed: access.unconfirmed }] : [];
    });
  });
}

export async function readGroupEntryOptions(database: SQLiteDatabase, groupId: number, shareId: number) {
  const cache = await readGroupCache(database);
  return cache?.groups.find(({ source }) => source.group.id === groupId)?.options?.[shareId];
}
