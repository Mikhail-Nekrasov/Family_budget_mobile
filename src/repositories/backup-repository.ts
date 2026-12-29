import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { GroupSnapshot } from '@/api/api-group-summary';
import { isCurrencyCode } from '@/constants/currencies';
import { DEFAULT_CATEGORIES } from '@/constants/default-categories';
import { runBudgetMutation } from '@/database/budget-mutation';
import { languages, type Language } from '@/i18n/languages';
import { markPreferenceOrderChanged } from '@/services/budget-preferences';
import { balanceChanges, columns, parseBackup, planImport, tables,
  type Backup, type Budget, type Change, type Row, type Table } from '@/services/budget-backup';
import { readGroupCache } from '@/services/group-snapshot-cache';
import type { ImportChoice } from '@/services/import-decisions';
import { isEntryDateAllowed } from '@/utils/entry-period';
import { markAccountOrderChanged } from './account-order-sync-repository';
import { getPrimaryCurrency } from './preferences-repository';
import { enqueueSyncCommand, queueSyncUpdate } from './sync-outbox-repository';

async function readPersonal(db: SQLiteDatabase) {
  const personal: Budget = { accounts: [], categories: [], entries: [], transfers: [] };
  for (const table of tables) {
    const order = table === 'accounts'
      ? 'LEFT JOIN account_order ON account_sync_id = accounts.sync_id ORDER BY sort_order, sync_id'
      : table === 'categories' ? 'ORDER BY type, sort_order, sync_id' : 'ORDER BY sync_id';
    personal[table] = await db.getAllAsync<Row>(`SELECT sync_id, ${columns[table].join(',')}
      FROM ${table} ${order}`);
  }
  return personal;
}

async function snapshot(db: SQLiteDatabase) {
  let data: Budget | undefined;
  await db.withExclusiveTransactionAsync(async tx => { data = await readPersonal(tx); });
  if (!data) throw new Error('Empty snapshot');
  return data;
}

const rules = {
  currency: isCurrencyCode, language: (code: string) => Object.prototype.hasOwnProperty.call(languages, code),
  category: (key: string, type: string) => DEFAULT_CATEGORIES.some(d => d.key === key && d.type === type),
  date: isEntryDateAllowed,
};

async function readExport(db: SQLiteDatabase, owner: string, language: Language, photo: string | null) {
  const personal = await readPersonal(db);
  const balances = Object.fromEntries((await db.getAllAsync<{ id: string; balance: number }>(
    'SELECT sync_id AS id, balance_minor AS balance FROM accounts')).map(row => [row.id, row.balance]));
  const cache = await readGroupCache(db);
  function author(group: GroupSnapshot | undefined,
    record: { createdByUsername?: string | null; createdByUserId?: number | null }) {
    return record.createdByUsername || group?.members?.find(member => member.userId === record.createdByUserId)?.username || null;
  }
  const groups = (cache?.groups ?? []).map(({ source, snapshot: group }) => ({
    name: source.group.name, mode: source.group.mode, description: source.group.description,
    accounts: group?.accounts.map(({ id, name, currencyCode, balance, archivedAt }) =>
      ({ id, name, currencyCode, balance, archivedAt })) ?? [],
    categories: group?.categories.map(({ id, name, type, defaultKey, nameOverrides }) =>
      ({ id, name, type, defaultKey, nameOverrides })) ?? [],
    entries: group?.entries.map(({ title, type, amount, dateTime, description, accountId, categoryId, categoryName, ...by }) =>
      ({ title, type, amount, dateTime, description, accountId, categoryId, categoryName, author: author(group, by) })) ?? [],
    transfers: group?.transfers?.map(({ fromAccountId, toAccountId, amount, targetAmount, dateTime, description, ...by }) =>
      ({ fromAccountId, toAccountId, amount, targetAmount, dateTime, description, author: author(group, by) })) ?? [],
    shared: group?.shares.map(({ account, operations }) => ({
      name: account.name, currencyCode: account.currencyCode,
      balance: account.balanceVisible ? account.balance : null,
      entries: operations.flatMap(({ deleted, data }) => deleted || !data ? [] : [{
        title: data.title, type: data.type, amount: data.amount, dateTime: data.dateTime,
        categoryName: data.categoryName, description: data.description, direction: data.direction, author: author(group, data),
      }]),
    })) ?? [],
    cross: group?.crossBudgetTransfers?.filter(t => !t.deleted).map(t => ({
      dateTime: t.dateTime, description: t.description, author: author(group, t),
      legs: t.legs.filter(l => !l.deleted).map(({ name, currencyCode, amount, direction }) =>
        ({ name, currencyCode, amount, direction })),
    })) ?? [],
  }));
  const external = await db.getAllAsync<{ account_sync_id: string; delta_minor: number; date_time: string; description: string | null }>(
    'SELECT account_sync_id, delta_minor, date_time, description FROM external_transfers ORDER BY date_time');
  return { ...personal, balances, format: 'FamilyBudget', version: 1, owner, created: new Date().toISOString(),
    settings: { currency: await getPrimaryCurrency(db), language, photo }, groups, external } satisfies Backup;
}

export type ExportData = Awaited<ReturnType<typeof readExport>>;
export async function exportBudget(db: SQLiteDatabase, owner: string, language: Language, photo: string | null) {
  let file: ExportData | undefined;
  await db.withExclusiveTransactionAsync(async tx => { file = await readExport(tx, owner, language, photo); });
  if (!file) throw new Error('Missing export');
  return file;
}

export async function previewBudget(db: SQLiteDatabase, owner: string, raw: string) {
  const file = parseBackup(raw, rules);
  const current = await snapshot(db);
  const plan = await planImport(file, owner, current, value => digestStringAsync(CryptoDigestAlgorithm.SHA256, value));
  return { file, current, owner, plan };
}
export type Preview = Awaited<ReturnType<typeof previewBudget>>;

const entities = { accounts: 'ACCOUNT', categories: 'CATEGORY', entries: 'ENTRY', transfers: 'TRANSFER' } as const;

function payload(table: Table, row: Row) {
  const fields: Record<string, unknown> = { syncId: row.sync_id };
  for (const key of columns[table]) {
    if (key === 'archived_at' || key === 'is_hidden' || (table === 'accounts' && key === 'icon_color')) continue;
    if (key === 'name_overrides_json') fields.nameOverrides = JSON.parse(String(row[key]));
    else fields[key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = row[key];
  }
  return fields;
}

async function writeRow(db: SQLiteDatabase, { table, incoming: row, current }: Change) {
  const keys = columns[table];
  const values = keys.map(k => row[k]);
  const needsBalance = !current && table === 'accounts';
  const syncId = row.sync_id;
  const entityType = entities[table];
  const identity = { entityType, entitySyncId: syncId };
  const fields = payload(table, row);
  if (!current) {
    if (needsBalance) values.push(row.opening_balance_minor);
    await db.runAsync(`INSERT INTO ${table} (sync_id,${keys.join(',')}${needsBalance ? ',balance_minor' : ''})
      VALUES (?,${values.map(() => '?').join(',')})`,
      syncId, ...values);
    if (table === 'accounts') await db.runAsync(
      'INSERT INTO account_order SELECT ?, COALESCE(MAX(sort_order),-1)+1 FROM account_order', syncId);
    if (table === 'categories') await db.runAsync(
      'UPDATE categories SET sort_order = (SELECT COALESCE(MAX(sort_order),-1)+1 FROM categories WHERE type=? AND sync_id<>?) WHERE sync_id=?',
      row.type, syncId, syncId);
    await enqueueSyncCommand(db, { ...identity, operation: 'CREATE', payload: fields, expectedServerVersion: null });
    return;
  }
  const meta = await db.getFirstAsync<{ serverId: number | null; serverVersion: number | null }>(
    `SELECT server_id AS serverId, server_version AS serverVersion FROM ${table} WHERE sync_id=?`, syncId);
  if (!meta) throw new Error('Missing record');
  await db.runAsync(`UPDATE ${table} SET ${keys.map(k => k + '=?').join(',')} WHERE sync_id=?`, ...values, syncId);
  const before = payload(table, current);
  if (JSON.stringify(fields) === JSON.stringify(before)) return;
  if (table === 'entries') fields.conflictBase = { ...before, version: meta.serverVersion };
  if (table === 'transfers' || table === 'accounts') fields.conflictBase = { ...current, version: meta.serverVersion };
  await queueSyncUpdate(db, { ...identity, ...meta }, fields);
}

export class StaleBackup extends Error {}

export async function restoreBudget(db: SQLiteDatabase, preview: Preview, choices: readonly ImportChoice[],
  preferences: boolean, active: () => boolean) {
  const { current, plan, file } = preview;
  if (choices.length !== plan.conflicts.length) throw new Error('Incomplete decisions');
  const changes = [...plan.additions, ...plan.conflicts.filter((_, i) => choices[i] === 'file')];
  const deltas = balanceChanges(changes);
  const reorder = (table: 'accounts' | 'categories') => {
    const ids = new Set([...plan.mapped[table], ...current[table]].map(r => r.sync_id));
    return Array.from(ids);
  };
  const orderChanged = (table: 'accounts' | 'categories') => preferences &&
    reorder(table).some((id, index) => id !== current[table][index]?.sync_id);
  await runBudgetMutation(db, async tx => {
    if (!active() || JSON.stringify(current) !== JSON.stringify(await readPersonal(tx))) throw new StaleBackup();
    const pending = await tx.getAllAsync<{ kind: string; id: string }>(
      "SELECT entity_type AS kind, entity_sync_id AS id FROM sync_outbox WHERE operation='DELETE' OR conflict_json IS NOT NULL");
    const blocked = new Set(pending.map(r => r.kind + r.id));
    if (changes.some(c => blocked.has(entities[c.table] + c.incoming.sync_id))) throw new StaleBackup();
    const archive = async (id: string, archived: boolean) => {
      const account = await tx.getFirstAsync<{ version: number | null }>('SELECT server_version AS version FROM accounts WHERE sync_id=?', id);
      await enqueueSyncCommand(tx, { entityType: 'ACCOUNT', entitySyncId: id, operation: archived ? 'ARCHIVE' : 'RESTORE',
        payload: { syncId: id }, expectedServerVersion: account?.version ?? null });
    };
    const changedAccounts = new Map(changes.filter(c => c.table === 'accounts').map(c => [c.incoming.sync_id, c.incoming]));
    for (const row of current.accounts) {
      if (!row.archived_at) continue;
      if (changedAccounts.has(row.sync_id) && !changedAccounts.get(row.sync_id)?.archived_at) await archive(row.sync_id, false);
      else if (deltas.has(row.sync_id)) throw new StaleBackup();
    }
    for (const table of tables) {
      for (const change of changes) if (change.table === table) await writeRow(tx, change);
    }
    for (const [id, delta] of deltas) {
      const account = await tx.getFirstAsync<{ balance: number }>('SELECT balance_minor AS balance FROM accounts WHERE sync_id=?', id);
      if (!account || !Number.isSafeInteger(account.balance)) throw new Error('Invalid balance');
      const amount = Number(BigInt(account.balance) + delta);
      if (!Number.isSafeInteger(amount)) throw new Error('Overflow');
      await tx.runAsync('UPDATE accounts SET balance_minor=? WHERE sync_id=?', amount, id);
    }
    for (const c of changes) {
      if (c.table === 'accounts' && c.incoming.archived_at && !c.current?.archived_at) await archive(c.incoming.sync_id, true);
    }
    if (preferences) {
      await tx.runAsync('UPDATE app_preferences SET primary_currency_code=? WHERE id=1', file.settings.currency);
      for (const table of ['accounts', 'categories'] as const) {
        if (!orderChanged(table)) continue;
        const ids = reorder(table);
        let index = 0;
        for (const id of ids) {
          await tx.runAsync(table === 'accounts' ? 'UPDATE account_order SET sort_order=? WHERE account_sync_id=?'
            : 'UPDATE categories SET sort_order=? WHERE sync_id=?', index++, id);
        }
      }
    }
    if (orderChanged('accounts') || plan.additions.some(c => c.table === 'accounts')) {
      await markAccountOrderChanged(tx);
      await markPreferenceOrderChanged(tx, 'order:account');
    }
    if (orderChanged('categories') || plan.additions.some(c => c.table === 'categories')) {
      await markPreferenceOrderChanged(tx, 'order:EXPENSE');
      await markPreferenceOrderChanged(tx, 'order:INCOME');
    }
    if (!active()) throw new StaleBackup();
  });
}
