import { DEFAULT_CATEGORIES } from '@/constants/default-categories';
import type { GroupSnapshot } from '@/api/api-group-summary';
import type { Account } from '@/models/account';
import type { Category } from '@/models/category';
import type { Entry } from '@/models/entry';
import type { EntryType } from '@/models/entry-type';
import { currencyFractionDigits, parseAmountToMinor } from '@/utils/money';

function categoryIcon(type: EntryType, defaultKey?: string | null, iconKey?: string | null) {
  return iconKey ?? DEFAULT_CATEGORIES.find((item) => item.key === defaultKey && item.type === type)?.iconKey
    ?? (type === 'INCOME' ? 'otherIncome' : 'otherExpense');
}

export type SummaryData = { accounts: Account[]; categories: Category[]; entries: Entry[] };
export const EMPTY_SUMMARY: SummaryData = { accounts: [], categories: [], entries: [] };

export function summaryBounds(bounds: { from?: Date; to?: Date }) {
  const local = (d?: Date) => d && new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  return { from: local(bounds.from), to: local(bounds.to) };
}

type Filter = { types: EntryType[]; from?: string; to?: string; accountIds?: readonly string[]; categoryIds?: readonly string[]; strictCategory?: boolean };

export function mergeSummary(personal: SummaryData, snapshots: GroupSnapshot[], filter: Filter,
  localCategories: readonly Category[] = personal.categories) {
  const accounts = new Map(personal.accounts.map((account) => [account.syncId, account]));
  const categories = new Map(personal.categories.map((category) => [category.syncId, category]));
  const defaultIdentity = (type: EntryType, key: string) => `default:${type}:${key}`;
  const localDefaults = new Map(localCategories.flatMap((category) => category.defaultKey
    ? [[defaultIdentity(category.type, category.defaultKey), category] as const] : []));
  const categoryAliases = new Map<string, string>();
  const entries = new Map<string, Entry>();
  const personalIds = new Set<string>();
  for (const entry of personal.entries) {
    personalIds.add(entry.syncId);
    if (snapshots.length) entries.set(entry.syncId, entry);
  }

  function author(value: { createdByUserId?: number | null; createdByUsername?: string | null }) {
    return { createdByUserId: value.createdByUserId, createdByUsername: value.createdByUsername };
  }

  function addAccount(syncId: string, name: string, currencyCode: string, iconKey: string | null, color: string | null,
    archivedAt: string | null, balance: number | string | null, ownerId?: number, ownerUsername?: string, filterAvailable = true) {
    const current = accounts.get(syncId);
    const balanceMinor = balance == null ? null : parseAmountToMinor(String(balance), currencyFractionDigits(currencyCode));
    if (current && !(current.balanceVisible === false && balanceMinor !== null)) {
      if (current.filterAvailable === false && filterAvailable) accounts.set(syncId, { ...current, filterAvailable: true });
      return;
    }
    accounts.set(syncId, {
      syncId, name, currencyCode, iconKey: iconKey ?? 'cash', iconColor: color,
      archivedAt, isHidden: 0, serverId: null, serverVersion: null, description: null,
      openingBalanceMinor: 0, balanceMinor: balanceMinor ?? 0, balanceVisible: balanceMinor !== null,
      ownerId, ownerUsername, filterAvailable: filterAvailable || current?.filterAvailable === true,
    });
  }

  function addCategory(category: Category, explicitIcon?: string | null) {
    const identity = category.defaultKey ? defaultIdentity(category.type, category.defaultKey) : undefined;
    const local = identity ? localDefaults.get(identity) : undefined;
    const id = local?.syncId ?? identity ?? category.syncId;
    categoryAliases.set(category.syncId, id);
    const previous = categories.get(id);
    if (local) {
      categories.set(id, local);
    } else if (!previous) {
      categories.set(id, { ...category, syncId: id });
    } else if (identity) {
      const standardIcon = categoryIcon(category.type, category.defaultKey);
      categories.set(id, {
        ...previous,
        iconColor: previous.iconColor ?? category.iconColor,
        iconKey: previous.iconKey === standardIcon ? explicitIcon ?? previous.iconKey : previous.iconKey,
      });
    }
    return id;
  }

  function addEntry(value: { syncId: string; title: string; type: EntryType; amount: number | string; dateTime: string; description: string | null; createdByUserId?: number | null; createdByUsername?: string | null },
    accountSyncId: string, categorySyncId: string, version: number | null, sharedScope?: Entry['sharedScope'], retained?: Entry['retained']) {
    const account = accounts.get(accountSyncId);
    if (!account) return;
    if (personalIds.has(value.syncId)) {
      const current = entries.get(value.syncId);
      if (current && value.createdByUserId != null) entries.set(value.syncId, { ...current, ...author(value) });
      return;
    }
    if (entries.has(value.syncId) && (entries.get(value.syncId)?.serverVersion ?? -1) >= (version ?? -1)) return;
    const amountMinor = parseAmountToMinor(String(value.amount), currencyFractionDigits(account.currencyCode));
    if (amountMinor === null || !value.dateTime) return;
    entries.set(value.syncId, {
      syncId: value.syncId, title: value.title, type: value.type, amountMinor, ...author(value), sharedScope, retained,
      dateTime: value.dateTime.slice(0, 19), description: value.description,
      accountSyncId, categorySyncId, serverVersion: version, serverId: null,
    });
  }

  function fallbackCategory(syncId: string, name: string, type: EntryType, color: string | null = null, iconKey?: string, defaultKey: string | null = null) {
    return addCategory({ syncId, name, type, serverId: null, serverVersion: null, defaultKey,
      nameOverrides: {}, sortOrder: 0, iconColor: color, iconKey: categoryIcon(type, defaultKey, iconKey) }, iconKey);
  }

  for (const snapshot of snapshots) {
    const memberNames = new Map(snapshot.members?.map((member) => [member.userId, member.username]));
    const accountKeys = new Map(snapshot.accounts.map((account) => [account.id, account.syncId]));
    const categoryKeys = new Map<number, string>();
    for (const account of snapshot.accounts) {
      addAccount(account.syncId, account.name, account.currencyCode, account.iconKey, account.color, account.archivedAt, account.balance);
    }
    for (const category of snapshot.categories) {
      const id = addCategory({ ...category, serverId: null, serverVersion: null, sortOrder: 0,
        iconColor: category.color, iconKey: categoryIcon(category.type, category.defaultKey, category.iconKey) }, category.iconKey);
      categoryKeys.set(category.id, id);
    }
    for (const entry of snapshot.entries) {
      const account = accountKeys.get(entry.accountId);
      if (!account) continue;
      const category = categoryKeys.get(entry.categoryId)
        ?? fallbackCategory(`group-category-${entry.categoryId}`, entry.categoryName, entry.type);
      addEntry(entry, account, category, entry.version, snapshot.group?.mode === 'ACTIVE'
        ? { groupId: snapshot.group.id, groupEntryId: entry.id, groupCategoryId: entry.categoryId, accountId: entry.accountId } : undefined);
    }
    for (const { account, operations } of snapshot.shares) {
      addAccount(account.accountSyncId, account.name, account.currencyCode, account.iconKey, account.color ?? null, null,
        account.active && account.balanceVisible && memberNames.has(account.ownerId) ? account.balance : null, account.ownerId, account.ownerUsername,
        account.active && memberNames.has(account.ownerId));
      for (const operation of operations) {
        const value = operation.data;
        if (operation.entityType !== 'ENTRY' || operation.deleted || !value) continue;
        const sourceCategory = value.categorySyncId ?? `shared-category-${account.accountSyncId}-${value.type}-${value.categoryName}`;
        const category = fallbackCategory(sourceCategory, value.categoryName, value.type,
          value.categoryColor ?? null, value.categoryIconKey, value.categoryDefaultKey);
        const username = value.createdByUserId === account.ownerId ? account.ownerUsername
          : value.createdByUserId == null ? null : memberNames.get(value.createdByUserId);
        addEntry({ ...value, syncId: operation.syncId, createdByUsername: value.createdByUsername ?? username },
          account.accountSyncId, category, operation.sourceVersion,
          snapshot.group?.mode === 'ACTIVE' && account.active && operation.sourceVersion != null
            ? { groupId: snapshot.group.id, shareId: account.id, accountId: account.accountId ?? undefined, categoryDefaultKey: value.categoryDefaultKey } : undefined,
          value.retainedEditable && snapshot.group?.mode === 'ACTIVE' && operation.sourceVersion != null
            ? { groupId: snapshot.group.id, groupName: snapshot.group.name, shareId: account.id, version: operation.sourceVersion,
              originalAccount: accounts.get(account.accountSyncId)!, originalCategory: categories.get(category)!,
              account: account.name + ' (' + account.currencyCode + ')', amount: String(value.amount), categoryName: value.categoryName }
            : undefined);
      }
    }
  }

  const accountIds = (filter.accountIds ?? []).filter((id) => accounts.has(id) && accounts.get(id)?.filterAvailable !== false);
  const categoryIds = [...new Set((filter.categoryIds ?? []).map((id) => categoryAliases.get(id) ?? id))]
    .filter((id) => {
      const category = categories.get(id);
      return category !== undefined && filter.types.includes(category.type);
    });
  const selectedAccounts = new Set(accountIds);
  const selectedCategories = new Set(categoryIds);
  const visible = (snapshots.length ? [...entries.values()] : personal.entries).filter((entry) => filter.types.includes(entry.type)
    && (!filter.from || entry.dateTime >= filter.from)
    && (!filter.to || entry.dateTime < filter.to)
    && (accountIds.length === 0 || selectedAccounts.has(entry.accountSyncId))
    && ((categoryIds.length === 0 && !filter.strictCategory) || selectedCategories.has(entry.categorySyncId)));
  if (snapshots.length || visible.some((entry, i) => i > 0 && visible[i - 1].dateTime < entry.dateTime)) {
    visible.sort((a, b) => b.dateTime.localeCompare(a.dateTime));
  }
  return { entries: visible, accounts: [...accounts.values()], categories: [...categories.values()].filter((category) => filter.types.includes(category.type)), accountIds, categoryIds, personalIds };
}
