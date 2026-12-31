import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-crypto') return nextResolve('node:crypto', context);
    if (specifier === '@react-native-async-storage/async-storage') {
      return nextResolve('data:text/javascript,export default {getItem: async () => null}', context);
    }
    if (specifier === 'expo/fetch') {
      const mock = 'export function fetch(url, options) { return globalThis.testEntryFetch(url, options); }';
      return nextResolve('data:text/javascript,' + encodeURIComponent(mock), context);
    }
    const source = specifier.startsWith('@/')
      ? new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url)
      : specifier.startsWith('./') && !/\.[cm]?[jt]sx?$/.test(specifier)
        ? new URL(specifier + '.ts', context.parentURL)
        : null;
    return nextResolve(source && existsSync(source) ? source.href : specifier, context);
  },
});

const { initializeDatabase } = await import('../src/database/initialize-database.ts');
const { createAccount, getAccountBySyncId, updateAccount, archiveAccount, canDeleteLocalAccount, deleteLocalAccount } = await import('../src/repositories/account-repository.ts');
const { createCategory, getCategoryBySyncId, updateCategory } = await import('../src/repositories/category-repository.ts');
const { createEntry, updateEntry, deleteEntry, getEntryBySyncId, resolveEntrySyncConflict } =
  await import('../src/repositories/entry-repository.ts');
const { claimNextSyncCommand } = await import('../src/repositories/sync-outbox-repository.ts');
const { uploadBudgetChanges } = await import('../src/services/upload-budget-changes.ts');
const { downloadProfileBudgetChanges } = await import('../src/services/initialize-profile-budget.ts');
const { createTransfer, updateTransfer, getTransferHistory } = await import('../src/repositories/transfer-repository.ts');
const { resolveBudgetEntityConflict } = await import('../src/services/budget-entity-conflict.ts');
const { listSyncConflicts } = await import('../src/services/pending-sync-conflicts.ts');

async function createFixture(t, filename = ':memory:', empty = false) {
  let sqlite = new DatabaseSync(filename);
  t.after(() => sqlite.close());
  t.after(() => { delete globalThis.testEntryFetch; });
  const database = {
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
    withExclusiveTransactionAsync(operation) {
      return this.withTransactionAsync(() => operation(this));
    },
    async withTransactionAsync(operation) {
      sqlite.exec('BEGIN');
      try {
        await operation();
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };

  await initializeDatabase(database);
  if (empty) return { database, sqlite };
  const account = await createAccount(database, {
    name: 'Cash', description: null, currencyCode: 'EUR', iconKey: 'cash',
    iconColor: null, openingBalanceMinor: 10_000, isHidden: 0,
  });
  const category = await createCategory(database, {
    name: 'Food', type: 'EXPENSE', iconKey: 'otherExpense', iconColor: null,
  });
  const input = {
    title: 'Lunch', amountMinor: 2_500, dateTime: new Date(), description: null,
    accountSyncId: account.syncId, categorySyncId: category.syncId,
  };
  const first = await createEntry(database, { ...input, type: 'EXPENSE' });
  const secondInput = { ...input, title: 'Dinner', amountMinor: 1_000 };
  const second = await createEntry(database, { ...secondInput, type: 'EXPENSE' });
  // Start with both expenses already acknowledged by the server at version 0.
  sqlite.exec('DELETE FROM sync_outbox;');
  const acknowledge = sqlite.prepare('UPDATE entries SET server_id = ?, server_version = 0 WHERE sync_id = ?');
  acknowledge.run(1, first.syncId);
  acknowledge.run(2, second.syncId);

  const remote = {
    id: 1, syncId: first.syncId, version: 1, title: 'Brunch', type: 'EXPENSE',
    amount: '40', currencyCode: 'EUR', accountName: account.name, categoryName: category.name,
    dateTime: first.dateTime, description: null, accountSyncId: account.syncId,
    categorySyncId: category.syncId, lastEditedBy: { id: 42, username: 'web-editor' },
  };
  const calls = [];
  return {
    reopen() { sqlite.close(); sqlite = new DatabaseSync(filename); },
    database, input, first, second, secondInput, remote, calls, account, category, sqlite,
    balance: () => sqlite.prepare('SELECT balance_minor AS balance FROM accounts WHERE sync_id = ?')
      .get(account.syncId).balance,
    pending: () => sqlite.prepare('SELECT COUNT(*) AS total FROM sync_outbox').get().total,
    mockServer(serverDeleted = false) {
      globalThis.testEntryFetch = (_url, { method, body }) => {
        const payload = JSON.parse(body);
        calls.push({ method, payload });
        if (payload.syncId === first.syncId && payload.expectedVersion === 0) {
          return serverDeleted
            ? Response.json({ message: 'Entry was deleted on the server' }, { status: 410 })
            : Response.json({ code: 'ENTRY_VERSION_CONFLICT', serverEntry: remote }, { status: 409 });
        }
        if (method === 'POST' && payload.expectedVersion !== undefined) {
          return Response.json({ syncId: payload.syncId, deleted: true });
        }
        const id = payload.syncId === first.syncId ? 1 : payload.syncId === second.syncId ? 2 : 3;
        return Response.json({ syncId: payload.syncId, version: (payload.expectedVersion ?? -1) + 1, id });
      };
    },
  };
}

test('syncs a one-sided group transfer and backfills an existing expense author', async (t) => {
  const { database, sqlite, account, first, remote } = await createFixture(t);
  const transferId = randomUUID();
  const otherAccount = randomUUID();
  const items = [
    { entityType: 'ACCOUNT', data: {
      id: 8, syncId: account.syncId, version: 1, name: account.name, description: null,
      currencyCode: 'EUR', iconKey: 'cash', archivedAt: null, shared: false, amount: 55,
    } },
    { entityType: 'ENTRY', data: {
      ...remote, title: first.title, amount: 25, version: 0,
      createdByUserId: 42, createdByUsername: 'group-member',
    } },
    { entityType: 'TRANSFER', data: {
      id: 10, syncId: transferId, version: 1, dateTime: first.dateTime, description: null,
      fromAccountOwned: true, toAccountOwned: false, fromAccountSyncId: account.syncId,
      toAccountSyncId: null, amount: 10, targetAmount: null, readOnly: true, crossBudget: true,
      participant: {
        groupId: 4, canEdit: true,
        source: { id: 8, syncId: account.syncId, name: 'Cash', owner: 'sender', icon: 'cash', color: null, currency: 'EUR', amount: 10 },
        target: { id: 9, syncId: otherAccount, name: 'Bank', owner: 'receiver', icon: 'card', color: '#234567', currency: 'USD', amount: 12 },
      },
    } },
  ];
  const id = randomUUID();
  sqlite.prepare('UPDATE sync_state SET initial_sync_complete = 1, download_cursor = ?').run(randomUUID());
  globalThis.testEntryFetch = (url) => {
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    if (url.endsWith('/sync/downloads')) return Response.json({ downloadId: id, itemCount: items.length, mode: 'DELTA' });
    return Response.json({
      downloadId: id, mode: 'DELTA', nextAfter: null, nextCursor: id,
      items: items.map((item, index) => ({ ...item, position: index + 1, syncId: item.data.syncId, action: 'UPSERT' })),
    });
  };
  await downloadProfileBudgetChanges(database, {});
  assert.equal((await getEntryBySyncId(database, first.syncId)).createdByUsername, 'group-member');
  assert.equal(sqlite.prepare('SELECT delta_minor FROM external_transfers WHERE sync_id = ?').get(transferId).delta_minor, -1000);
  const savedAccount = await getAccountBySyncId(database, account.syncId);
  assert.equal(savedAccount.balanceMinor, 5500);
  assert.equal(savedAccount.openingBalanceMinor, 10000);
  const [transfer] = await getTransferHistory(database, { accountSyncIds: [] });
  assert.equal(transfer.toName, 'Bank (receiver)');
  assert.equal(transfer.toIconColor, '#234567');
  assert.equal(transfer.targetAmountMinor, 1200);
  assert.deepEqual(transfer.participant, { canEdit: true, sourceId: 8, targetId: 9 });
});

test('queues a personal expense with its original event time across offline edits and retries', async (t) => {
  const { database, sqlite, input } = await createFixture(t);
  const entry = await createEntry(database, { ...input, title: 'Offline expense', type: 'EXPENSE', timedSync: true });
  const row = sqlite.prepare("SELECT json_extract(payload_json, '$.creationEventTime') AS createdAt FROM sync_outbox WHERE entity_sync_id = ?").get(entry.syncId);
  await updateEntry(database, entry.syncId, { ...input, title: 'Edited offline', timedSync: true });
  const first = await claimNextSyncCommand(database, 'Europe/Helsinki');
  const retry = await claimNextSyncCommand(database, 'America/New_York');
  assert.match(first.request.path, /\/api\/sync\/timed\/entries\//);
  assert.deepEqual(retry.request, first.request);
  assert.deepEqual(JSON.parse(first.request.body).eventTime, { occurredAt: row.createdAt, createdAt: row.createdAt });
  assert.equal(JSON.parse(first.request.body).mutation.title, 'Edited offline');
});

async function readConflict(database) {
  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  const conflicts = await listSyncConflicts(database);
  assert.equal(conflicts.length, 1);
  return conflicts[0];
}

test('bulk access retains the previous choice for mixed accounts and follows a unanimous change', async () => {
  const { reconcileBulkShareSettings } = await import('../src/services/personal-account-sharing.ts');
  const previous = { granted: true, showBalance: true, revealHistory: false };
  const shared = { granted: true, showBalance: false, revealHistory: true };
  const privateAccount = { granted: false, showBalance: true, revealHistory: false };
  assert.deepEqual(reconcileBulkShareSettings(previous, [shared, privateAccount]), { ...shared, granted: true });
  assert.deepEqual(reconcileBulkShareSettings(shared, [privateAccount, privateAccount]), { ...shared, granted: false });
  assert.deepEqual(reconcileBulkShareSettings(previous, [previous, shared]), previous);
});

test('new entries offer only foreign accounts with creation rights in active groups', async () => {
  const { listWritableSharedEntryAccounts } = await import('../src/services/group-snapshot-cache.ts');
  const account = (id, fields = {}) => ({ account: { id, accountId: id, ownerId: 2, active: true, ...fields } });
  const group = (id, mode, shares) => ({
    source: { group: { id, mode } }, snapshot: { shares },
    options: Object.fromEntries(shares.map(({ account }) => [account.id, {
      permissions: { ownOperations: account.id !== 2, otherOperations: true },
      categories: [{ type: 'EXPENSE' }],
    }])),
  });
  const cache = { groups: [
    group(11, 'ACTIVE', [account(1), account(2), account(3, { active: false }), account(4, { ownerId: 1 })]),
    group(12, 'ARCHIVED', [account(5)]),
  ] };
  assert.deepEqual(listWritableSharedEntryAccounts(cache, '1', 'EXPENSE').map(({ account }) => account.id), [1]);
  assert.deepEqual(listWritableSharedEntryAccounts(cache, '1', 'INCOME'), []);
  cache.groups.push(group(13, 'ACTIVE', [account(6)]));
  cache.groups[2].options[6].unconfirmed = true;
  const destinations = listWritableSharedEntryAccounts(cache, '1', 'EXPENSE', false);
  assert.deepEqual(destinations.map(({ account }) => account.id), [1, 2, 6]);
  assert.equal(destinations[2].unconfirmed, true);
  assert.deepEqual(listWritableSharedEntryAccounts(cache, '1', 'EXPENSE').map(({ account }) => account.id), [1, 6]);
});

test('group cache keeps a reachable membership offline and purges removed memberships after refresh', async (t) => {
  const { database } = await createFixture(t);
  const { readGroupCache, syncGroupCache } = await import('../src/services/group-snapshot-cache.ts');
  let memberships = [1, 2];
  globalThis.testEntryFetch = (url) => {
    const path = new URL(url).pathname;
    if (path === '/api/groups/sync-memberships') {
      return Response.json(memberships.map((id) => ({
        group: { id, name: `Group ${id}`, mode: 'ACTIVE' },
        showInPersonalBudget: true, selectedInSummary: true,
      })));
    }
    const groupId = Number(path.split('/')[3]);
    if (path.endsWith('/budget-snapshot')) {
      return Response.json({
        accounts: [], categories: [], shares: [], entries: [{ title: `Cached entry ${groupId}` }],
      });
    }
    return Response.json([]);
  };

  assert.equal(await syncGroupCache(database, '1', {}), true);
  assert.deepEqual((await readGroupCache(database)).groups.map(({ snapshot }) => snapshot.entries[0].title),
    ['Cached entry 1', 'Cached entry 2']);

  const fetchGroup = globalThis.testEntryFetch;
  globalThis.testEntryFetch = () => { throw new Error('Offline'); };
  await assert.rejects(syncGroupCache(database, '1', {}));
  assert.equal((await readGroupCache(database)).groups.length, 2);

  memberships = [2];
  globalThis.testEntryFetch = fetchGroup;
  assert.equal(await syncGroupCache(database, '1', {}), true);
  assert.deepEqual((await readGroupCache(database)).groups.map(({ source }) => source.group.id), [2]);
});

test('summary selections take effect from the cache before the server confirms them', async (t) => {
  const { database } = await createFixture(t);
  const { previewGroupSummarySelection, readGroupCache, writeGroupSummaryPreference } =
    await import('../src/services/group-snapshot-cache.ts');
  const group = { source: { group: { id: 8 }, selectedInSummary: false }, snapshot: { entries: [{ title: 'Cached' }] } };
  await database.runAsync('INSERT INTO group_snapshot_cache (id, payload) VALUES (1, ?)', JSON.stringify({ groups: [group] }));
  const selected = async () => (await readGroupCache(database)).groups[0].source.selectedInSummary;

  const rejected = previewGroupSummarySelection(database, new Map([[8, true]]));
  assert.equal(await selected(), true);
  rejected();
  assert.equal(await selected(), false);

  const accepted = previewGroupSummarySelection(database, new Map([[8, true]]));
  await writeGroupSummaryPreference(database, 8, 'selectedInSummary', true);
  accepted();
  assert.equal(await selected(), true);
  assert.deepEqual((await readGroupCache(database)).groups[0].snapshot, group.snapshot);
});

test('budget changes notify both chart subscribers and the upload scheduler only after a committed edit', async (t) => {
  const { database, first, input } = await createFixture(t);
  const { subscribeToBudgetMutations } = await import('../src/database/budget-mutation.ts');
  let chartRefreshes = 0;
  let uploadWakeups = 0;
  const unsubscribe = subscribeToBudgetMutations(database, () => { chartRefreshes++; });
  subscribeToBudgetMutations(database, () => { uploadWakeups++; });
  await getEntryBySyncId(database, first.syncId);
  assert.deepEqual([chartRefreshes, uploadWakeups], [0, 0]);
  await updateEntry(database, first.syncId, { ...input, amountMinor: 3_000 });
  assert.deepEqual([chartRefreshes, uploadWakeups], [1, 1]);
  unsubscribe();
  await updateEntry(database, first.syncId, { ...input, amountMinor: 3_100 });
  assert.deepEqual([chartRefreshes, uploadWakeups], [1, 2]);
});

for (const choice of ['local', 'server']) {
  test(`multiple local edits versus a server edit — keep ${choice}`, async (t) => {
    const fixture = await createFixture(t);
    const { database, first, input, calls } = fixture;
    await updateEntry(database, first.syncId, { ...input, amountMinor: 3_000 });
    await claimNextSyncCommand(database);
    await updateEntry(database, first.syncId, { ...input, amountMinor: 3_500 });
    assert.equal(fixture.pending(), 2);
    fixture.mockServer();
    const conflict = await readConflict(database);
    assert.equal(conflict.base.amountMinor, 2_500);
    assert.equal(conflict.local.amountMinor, 3_500);
    assert.equal(conflict.server.editor, 'web-editor');
    await resolveEntrySyncConflict(database, conflict, choice);
    assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
    assert.equal(fixture.pending(), 0);
    assert.equal(fixture.balance(), choice === 'local' ? 5_500 : 5_000);
    if (choice === 'local') {
      assert.equal(calls[1].payload.expectedVersion, 1);
      assert.equal(calls[1].payload.amount, 35);
    } else assert.equal(calls.length, 1);
  });

  test(`server deletion versus a local edit — keep ${choice} and send the next edit`, async (t) => {
    const fixture = await createFixture(t);
    const { database, first, second, input, secondInput, calls } = fixture;
    await updateEntry(database, first.syncId, { ...input, amountMinor: 3_000 });
    await updateEntry(database, second.syncId, { ...secondInput, amountMinor: 2_000 });
    fixture.mockServer(true);
    const conflict = await readConflict(database);
    assert.equal(conflict.server, null);
    assert.equal(conflict.local.amountMinor, 3_000);
    await resolveEntrySyncConflict(database, conflict, choice);
    assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
    assert.equal(await getEntryBySyncId(database, first.syncId), null);
    assert.equal(fixture.pending(), 0);
    assert.equal(fixture.balance(), choice === 'local' ? 5_000 : 8_000);
    assert.equal(calls[1].payload.syncId, second.syncId);
    assert.equal(calls[1].payload.amount, 20);
    if (choice === 'local') {
      assert.equal(calls[2].method, 'POST');
      assert.notEqual(calls[2].payload.syncId, first.syncId);
      assert.equal(calls[2].payload.amount, 30);
    } else assert.equal(calls.length, 2);
  });
}

test('a server edit restores a locally deleted expense without prompting', async (t) => {
  const fixture = await createFixture(t);
  const { database, first, input, calls } = fixture;
  await updateEntry(database, first.syncId, { ...input, amountMinor: 3_000 });
  await claimNextSyncCommand(database);
  await deleteEntry(database, first.syncId);
  fixture.mockServer();
  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.deepEqual(await listSyncConflicts(database), []);
  assert.equal(fixture.pending(), 0);
  assert.equal(fixture.balance(), 5_000);
  const entry = await getEntryBySyncId(database, first.syncId);
  assert.equal(entry.serverId, 1);
  assert.equal(entry.amountMinor, 4_000);
  assert.equal(calls.length, 1);
});

for (const entity of ['CATEGORY', 'ACCOUNT', 'TRANSFER']) {
  for (const choice of ['local', 'server']) {
    test(`${entity} version conflict — keep ${choice} and send the next edit`, async (t) => {
      const fixture = await createFixture(t);
      const { account, category, database, sqlite, second, secondInput, calls } = fixture;
      sqlite.exec('UPDATE accounts SET server_id = 1, server_version = 0');
      sqlite.exec('UPDATE categories SET server_id = 1, server_version = 0');
      const accountData = {
        id: 1, syncId: account.syncId, name: 'Cash on server', description: null, currencyCode: 'EUR',
        iconKey: 'cash', archivedAt: null, shared: false, amount: 65, version: 1,
      };
      const categoryData = {
        id: 1, syncId: category.syncId, name: 'Food on server', type: 'EXPENSE', readOnly: false, version: 1,
      };
      const items = [
        ['ACCOUNT', accountData],
        ['CATEGORY', categoryData],
        ['ENTRY', { ...fixture.remote, amount: 25 }],
        ['ENTRY', { ...fixture.remote, id: 2, syncId: second.syncId, title: 'Dinner', amount: 10 }],
      ];
      let syncId;
      let target;
      if (entity === 'CATEGORY') {
        syncId = category.syncId;
        await updateCategory(database, syncId, { name: 'Food on phone', iconKey: 'otherExpense', iconColor: null, language: 'en' });
      } else if (entity === 'ACCOUNT') {
        syncId = account.syncId;
        await archiveAccount(database, syncId);
      } else {
        target = await createAccount(database, {
          name: 'Savings', description: null, currencyCode: 'EUR', iconKey: 'cash',
          iconColor: null, openingBalanceMinor: 0, isHidden: 0,
        });
        sqlite.prepare('UPDATE accounts SET server_id = 2, server_version = 0 WHERE sync_id = ?').run(target.syncId);
        const input = {
          fromAccountSyncId: account.syncId, toAccountSyncId: target.syncId,
          amountMinor: 500, targetAmountMinor: null, dateTime: new Date(), description: '',
        };
        await createTransfer(database, input);
        syncId = sqlite.prepare('SELECT sync_id AS id FROM transfers').get().id;
        sqlite.exec('UPDATE transfers SET server_id = 1, server_version = 0; DELETE FROM sync_outbox');
        await updateTransfer(database, syncId, { ...input, amountMinor: 800 });
        accountData.amount = 53;
        items.push(['ACCOUNT', { ...accountData, syncId: target.syncId, id: 2, name: target.name, amount: 12 }]);
        items.push(['TRANSFER', {
          syncId, id: 1, version: 1, fromAccountSyncId: account.syncId, toAccountSyncId: target.syncId,
          amount: 12, targetAmount: 12, fromAccountOwned: true, toAccountOwned: true,
          sourceCurrencyCode: 'EUR', targetCurrencyCode: 'EUR', dateTime: fixture.first.dateTime, description: null,
        }]);
      }
      await updateEntry(database, second.syncId, { ...secondInput, amountMinor: 2_000 });
      const downloadId = randomUUID();
      globalThis.testEntryFetch = (url, { method, body }) => {
        if (url.endsWith('/sync/downloads')) return Response.json({ downloadId, itemCount: items.length, mode: 'FULL' });
        if (url.includes(`/sync/downloads/${downloadId}?`)) {
          return Response.json({
            downloadId, mode: 'FULL', nextAfter: null, nextCursor: downloadId,
            items: items.map(([entityType, data], index) => ({
              action: 'UPSERT', position: index + 1, entityType, syncId: data.syncId, data,
            })),
          });
        }
        if (url.endsWith('/complete')) return new Response(null, { status: 204 });
        const payload = JSON.parse(body);
        calls.push({ method, payload });
        if (payload.syncId === syncId && payload.expectedVersion === 0) {
          return Response.json({ message: 'Version conflict' }, { status: 409 });
        }
        return Response.json({ syncId: payload.syncId, id: payload.syncId === second.syncId ? 2 : 1,
          version: payload.expectedVersion + 1 });
      };

      const conflict = await readConflict(database);
      assert.equal(conflict.entity, entity);
      assert.equal(conflict.canKeepLocal, true);
      await resolveBudgetEntityConflict(database, conflict, choice);
      assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
      assert.equal(fixture.pending(), 0);
      const next = calls.findIndex(({ payload }) => payload.syncId === second.syncId);
      assert.ok(next >= 1);
      if (choice === 'local') {
        const retried = calls.findIndex(({ payload }) => payload.syncId === syncId && payload.expectedVersion === 1);
        assert.ok(retried >= 1);
        assert.equal(retried < next, entity === 'ACCOUNT');
      }
      if (entity === 'CATEGORY') {
        assert.equal((await getCategoryBySyncId(database, syncId)).name,
          choice === 'local' ? 'Food on phone' : 'Food on server');
      } else if (entity === 'ACCOUNT') {
        assert.equal((await getAccountBySyncId(database, syncId)).archivedAt !== null, choice === 'local');
        assert.equal(fixture.balance(), 5_500);
      } else {
        assert.equal(fixture.balance(), choice === 'local' ? 4_700 : 4_300);
        assert.equal((await getAccountBySyncId(database, target.syncId)).balanceMinor, choice === 'local' ? 800 : 1_200);
      }
    });
  }
}

test('a deleted server category with local references is preserved along with its queued edit', async (t) => {
  const fixture = await createFixture(t);
  const { database, sqlite, category, first } = fixture;
  sqlite.exec('UPDATE categories SET server_id = 1, server_version = 0');
  await updateCategory(database, category.syncId, {
    name: 'Local category', iconKey: 'otherExpense', iconColor: null, language: 'en',
  });
  const downloadId = randomUUID();
  globalThis.testEntryFetch = (url) => {
    if (url.endsWith('/sync/downloads')) return Response.json({ downloadId, itemCount: 0, mode: 'FULL' });
    if (url.includes(`/sync/downloads/${downloadId}?`)) {
      return Response.json({ downloadId, mode: 'FULL', nextAfter: null, nextCursor: downloadId, items: [] });
    }
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    return Response.json({ message: 'Category is unavailable for synchronization' }, { status: 404 });
  };
  const conflict = await readConflict(database);
  assert.equal(conflict.linkedLocally, true);
  assert.equal(conflict.canKeepLocal, false);
  await assert.rejects(resolveBudgetEntityConflict(database, conflict, 'server'), /depend/);
  assert.equal(fixture.pending(), 1);
  assert.equal((await getEntryBySyncId(database, first.syncId)).categorySyncId, category.syncId);
  assert.equal((await getCategoryBySyncId(database, category.syncId)).name, 'Local category');
  assert.equal(fixture.balance(), 6_500);
});

test('a delta restores the authoritative balance even at an already accepted account version', async (t) => {
  const { database, sqlite, account, first, remote, balance } = await createFixture(t);
  const cursor = randomUUID();
  const downloadId = randomUUID();
  sqlite.prepare('UPDATE sync_state SET initial_sync_complete = 1, download_cursor = ?').run(cursor);
  sqlite.exec('UPDATE accounts SET server_id = 1, server_version = 1');
  const items = [
    { entityType: 'ACCOUNT', data: {
      id: 1, syncId: account.syncId, version: 1, name: account.name, description: null,
      currencyCode: 'EUR', iconKey: 'cash', archivedAt: null, shared: false, amount: 50,
    } },
    { entityType: 'ENTRY', data: { ...remote, syncId: first.syncId, amount: 40 } },
  ];
  globalThis.testEntryFetch = (url) => {
    if (url.endsWith('/sync/downloads')) return Response.json({ downloadId, itemCount: items.length, mode: 'DELTA' });
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    return Response.json({
      downloadId, mode: 'DELTA', nextAfter: null, nextCursor: downloadId,
      items: items.map((item, index) => ({
        ...item, syncId: item.data.syncId, action: 'UPSERT', position: index + 1,
      })),
    });
  };
  assert.equal(await downloadProfileBudgetChanges(database, {}), true);
  assert.equal(balance(), 5_000);
  assert.equal((await getAccountBySyncId(database, account.syncId)).openingBalanceMinor, 10_000);
});

test('a shared personal account updates its balance and advances the personal download cursor', async (t) => {
  const { database, sqlite, account, first, remote, balance } = await createFixture(t);
  const cursor = randomUUID();
  const downloadId = randomUUID();
  sqlite.prepare('UPDATE sync_state SET initial_sync_complete = 1, download_cursor = ?').run(cursor);
  sqlite.exec('UPDATE accounts SET server_id = 1, server_version = 1');
  const items = [
    { entityType: 'ACCOUNT', data: {
      id: 1, syncId: account.syncId, version: 1, name: account.name, description: null,
      currencyCode: 'EUR', iconKey: 'cash', archivedAt: null, shared: true, amount: 50,
    } },
    { entityType: 'ENTRY', data: { ...remote, syncId: first.syncId, amount: 40 } },
  ];
  globalThis.testEntryFetch = (url) => {
    if (url.endsWith('/sync/downloads')) return Response.json({ downloadId, itemCount: items.length, mode: 'DELTA' });
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    return Response.json({
      downloadId, mode: 'DELTA', nextAfter: null, nextCursor: downloadId,
      items: items.map((item, index) => ({
        ...item, syncId: item.data.syncId, action: 'UPSERT', position: index + 1,
      })),
    });
  };
  assert.equal(await downloadProfileBudgetChanges(database, {}), true);
  assert.equal(balance(), 5_000);
  assert.equal(sqlite.prepare('SELECT download_cursor AS cursor FROM sync_state').get().cursor, downloadId);
  assert.equal((await getAccountBySyncId(database, account.syncId)).openingBalanceMinor, 10_000);
});

test('restores a legacy category and retries the exact stored expense command', async (t) => {
  const { database, sqlite, account, category, input, pending, balance } = await createFixture(t);
  sqlite.exec('UPDATE categories SET server_id = 1, server_version = 4');
  const entry = await createEntry(database, { ...input, type: 'EXPENSE', amountMinor: 300 });
  const restoreToken = randomUUID();
  const originalRequests = [];
  let restored = false;
  globalThis.testEntryFetch = (url, { body }) => {
    const data = JSON.parse(body);
    if (url.endsWith('/dependencies/restore')) {
      assert.deepEqual(data, {
        entityType: 'CATEGORY', syncId: category.syncId, restoreToken,
        categoryName: category.name, categoryType: 'EXPENSE', categoryVersion: 4,
      });
      restored = true;
      return Response.json({ syncId: category.syncId, id: 2, version: 5 });
    }
    originalRequests.push({ url, body });
    if (!restored) {
      return Response.json({
        code: 'SYNC_DEPENDENCY_DELETED',
        dependency: { entityType: 'CATEGORY', syncId: category.syncId, restoreToken, needsCategoryDetails: true },
      }, { status: 409 });
    }
    assert.equal(data.accountSyncId, account.syncId);
    assert.equal(data.categorySyncId, category.syncId);
    return Response.json({ id: 3, version: 0, syncId: entry.syncId }, { status: 201 });
  };

  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.deepEqual(originalRequests, [originalRequests[0], originalRequests[0]]);
  assert.equal((await getEntryBySyncId(database, entry.syncId)).categorySyncId, category.syncId);
  assert.equal((await getCategoryBySyncId(database, category.syncId)).serverVersion, 5);
  assert.equal(pending(), 0);
  assert.equal(balance(), 6_200);
});

test('restores both accounts for an offline cross-currency transfer without reapplying the local balances', async (t) => {
  const { database, sqlite, account, pending } = await createFixture(t);
  const target = await createAccount(database, {
    name: 'JPY', description: null, currencyCode: 'JPY', iconKey: 'cash',
    iconColor: null, openingBalanceMinor: 50, isHidden: 0,
  });
  sqlite.exec('DELETE FROM sync_outbox; UPDATE accounts SET server_id = rowid, server_version = 1');
  await createTransfer(database, {
    fromAccountSyncId: account.syncId, toAccountSyncId: target.syncId,
    amountMinor: 500, targetAmountMinor: 750, dateTime: new Date(), description: '',
  });

  const tokens = new Map([[account.syncId, randomUUID()], [target.syncId, randomUUID()]]);
  const restored = [];
  const transferRequests = [];
  globalThis.testEntryFetch = (url, { body }) => {
    const data = JSON.parse(body);
    if (url.endsWith('/dependencies/restore')) {
      assert.equal(data.restoreToken, tokens.get(data.syncId));
      assert.deepEqual(Object.keys(data).sort(), ['entityType', 'restoreToken', 'syncId']);
      restored.push(data.syncId);
      return Response.json({ syncId: data.syncId, id: restored.length, version: 2 });
    }
    transferRequests.push({ url, body });
    const missing = [account.syncId, target.syncId].find((id) => !restored.includes(id));
    if (missing) {
      return Response.json({
        code: 'SYNC_DEPENDENCY_DELETED',
        dependency: { entityType: 'ACCOUNT', syncId: missing, restoreToken: tokens.get(missing) },
      }, { status: 409 });
    }
    assert.equal(data.amount, 5);
    assert.equal(data.targetAmount, 750);
    return Response.json({ id: 1, version: 0, syncId: data.syncId }, { status: 201 });
  };
  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.deepEqual(restored, [account.syncId, target.syncId]);
  assert.deepEqual(transferRequests, Array(3).fill(transferRequests[0]));
  assert.equal((await getAccountBySyncId(database, account.syncId)).balanceMinor, 6_000);
  assert.equal((await getAccountBySyncId(database, target.syncId)).balanceMinor, 800);
  assert.equal(pending(), 0);
});

test('a lost restore response keeps the original command ready for a retry', async (t) => {
  const { database, account, input, pending, balance } = await createFixture(t);
  const entry = await createEntry(database, { ...input, type: 'EXPENSE', amountMinor: 300 });
  const token = randomUUID();
  let restored = false;
  const commands = [];
  globalThis.testEntryFetch = (url, { body }) => {
    if (url.endsWith('/dependencies/restore')) {
      restored = true;
      throw new Error('Network response lost');
    }
    commands.push({ url, body });
    if (restored) return Response.json({ id: 3, version: 0, syncId: entry.syncId });
    return Response.json({
      code: 'SYNC_DEPENDENCY_DELETED',
      dependency: { entityType: 'ACCOUNT', syncId: account.syncId, restoreToken: token },
    }, { status: 409 });
  };

  await assert.rejects(uploadBudgetChanges(database, {}, () => true), /response lost/);
  assert.equal(pending(), 1);
  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.deepEqual(commands, [commands[0], commands[0]]);
  assert.equal(pending(), 0);
  assert.equal(balance(), 6_200);
});

test('deletes a synchronized empty account with its last acknowledged version', async (t) => {
  const { database, sqlite, pending } = await createFixture(t);
  const account = await createAccount(database, {
    name: 'Empty', description: null, currencyCode: 'EUR', iconKey: 'cash',
    iconColor: null, openingBalanceMinor: 0, isHidden: 0,
  });
  sqlite.prepare('UPDATE accounts SET server_id = 7, server_version = 4 WHERE sync_id = ?').run(account.syncId);
  sqlite.prepare('DELETE FROM sync_outbox WHERE entity_sync_id = ?').run(account.syncId);

  assert.equal(await canDeleteLocalAccount(database, account.syncId), true);
  await deleteLocalAccount(database, account.syncId);
  assert.equal(await getAccountBySyncId(database, account.syncId), null);
  assert.equal(pending(), 1);
  globalThis.testEntryFetch = (url, { method, body }) => {
    assert.match(url, /\/api\/sync\/accounts\/[^/]+\/delete$/);
    assert.equal(method, 'POST');
    assert.deepEqual(JSON.parse(body), { syncId: account.syncId, expectedVersion: 4 });
    return Response.json({ syncId: account.syncId, deleted: true });
  };
  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.equal(pending(), 0);
});

test('keeps accounts used by entries or transfers and cancels unused unsent accounts', async (t) => {
  const { database, account, pending } = await createFixture(t);
  const target = await createAccount(database, {
    name: 'Target', description: null, currencyCode: 'EUR', iconKey: 'cash',
    iconColor: null, openingBalanceMinor: 0, isHidden: 0,
  });
  const unused = await createAccount(database, {
    name: 'Unused', description: null, currencyCode: 'EUR', iconKey: 'cash',
    iconColor: null, openingBalanceMinor: 0, isHidden: 0,
  });
  await createTransfer(database, {
    fromAccountSyncId: account.syncId, toAccountSyncId: target.syncId,
    amountMinor: 100, targetAmountMinor: null, dateTime: new Date(), description: '',
  });
  const before = pending();
  for (const item of [account, target]) {
    assert.equal(await canDeleteLocalAccount(database, item.syncId), false);
    await assert.rejects(deleteLocalAccount(database, item.syncId), /entries or transfers/);
  }
  assert.equal(pending(), before);
  assert.equal(await canDeleteLocalAccount(database, unused.syncId), true);
  await deleteLocalAccount(database, unused.syncId);
  assert.equal(await getAccountBySyncId(database, unused.syncId), null);
  assert.equal(pending(), before - 1);
});

test('parks multiple conflicts durably and sends an independent expense on the same account', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'family-budget-conflicts-'));
  const filename = join(directory, 'budget.sqlite');
  const { database, first, second, input, secondInput, remote, pending } = await createFixture(t, filename);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  await updateEntry(database, first.syncId, { ...input, amountMinor: 3_000 });
  await claimNextSyncCommand(database);
  await updateEntry(database, first.syncId, { ...input, amountMinor: 3_500 });
  await updateEntry(database, second.syncId, { ...secondInput, amountMinor: 1_500 });
  const independent = await createEntry(database, { ...input, title: 'Coffee', type: 'EXPENSE', amountMinor: 200 });
  const sent = [];
  globalThis.testEntryFetch = (_url, { body }) => {
    const data = JSON.parse(body);
    sent.push(data);
    if (data.syncId !== independent.syncId) {
      return Response.json({ code: 'ENTRY_VERSION_CONFLICT', serverEntry: { ...remote, syncId: data.syncId } }, { status: 409 });
    }
    return Response.json({ id: 3, version: 0, syncId: data.syncId });
  };

  let parked = 0;
  const result = await uploadBudgetChanges(database, {}, () => true, undefined, () => { parked++; });
  assert.equal(result, 'complete');
  assert.equal(parked, 2);
  assert.deepEqual(sent.map((item) => item.syncId), [first.syncId, second.syncId, independent.syncId]);
  assert.equal(pending(), 3);
  assert.equal(await claimNextSyncCommand(database), null);
  const reopened = new DatabaseSync(filename);
  try {
    const conflicts = await listSyncConflicts({
      getAllAsync: async (sql) => reopened.prepare(sql).all(),
    });
    assert.equal(conflicts.length, 2);
    assert.equal(conflicts[0].local.amountMinor, 3_500);
    assert.equal(conflicts[1].local.amountMinor, 1_500);
  } finally {
    reopened.close();
  }
});

test('restores a locally deleted account after an expense was added on the server', async (t) => {
  const { database, sqlite, category, remote, pending } = await createFixture(t);
  const account = await createAccount(database, {
    name: 'Deleted locally', description: null, currencyCode: 'EUR', iconKey: 'cash',
    iconColor: null, openingBalanceMinor: 10_000, isHidden: 0,
  });
  sqlite.prepare('UPDATE accounts SET server_id = 8, server_version = 0 WHERE sync_id = ?').run(account.syncId);
  sqlite.prepare('DELETE FROM sync_outbox WHERE entity_sync_id = ?').run(account.syncId);
  sqlite.prepare('UPDATE sync_state SET initial_sync_complete = 1, download_cursor = ?').run(randomUUID());
  await deleteLocalAccount(database, account.syncId);
  const items = [
    { entityType: 'ACCOUNT', data: {
      id: 8, syncId: account.syncId, version: 1, name: account.name, description: null,
      currencyCode: 'EUR', iconKey: 'cash', archivedAt: null, shared: false, amount: 70,
    } },
    { entityType: 'CATEGORY', data: {
      id: 1, syncId: category.syncId, version: 0, name: category.name, type: 'EXPENSE', readOnly: false,
    } },
    { entityType: 'ENTRY', data: {
      ...remote, id: 9, syncId: randomUUID(), accountSyncId: account.syncId, amount: 30,
    } },
  ];
  const downloads = new Map();
  globalThis.testEntryFetch = (url, { body }) => {
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    if (url.endsWith('/sync/downloads')) {
      const id = randomUUID();
      const mode = JSON.parse(body).cursor ? 'DELTA' : 'FULL';
      downloads.set(id, mode);
      return Response.json({ downloadId: id, itemCount: items.length, mode });
    }
    const page = url.match(/\/sync\/downloads\/([^?]+)\?/);
    if (page) {
      return Response.json({
        downloadId: page[1], mode: downloads.get(page[1]), nextAfter: null, nextCursor: page[1],
        items: items.map((item, index) => ({
          ...item, syncId: item.data.syncId, action: 'UPSERT', position: index + 1,
        })),
      });
    }
    return Response.json({ message: 'Account version conflict' }, { status: 409 });
  };

  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.equal(pending(), 0);
  assert.deepEqual(await listSyncConflicts(database), []);
  assert.equal(await downloadProfileBudgetChanges(database, {}), true);
  assert.equal((await getAccountBySyncId(database, account.syncId)).balanceMinor, 7_000);
  assert.equal((await getEntryBySyncId(database, items[2].data.syncId)).amountMinor, 3_000);
});

for (const mode of ['independent', 'disputed']) {
  test(`merges entry fields and preserves the local note — ${mode}`, async (t) => {
    const { database, first, input, remote, pending, balance } = await createFixture(t);
    const local = { ...input, description: 'Phone note', amountMinor: mode === 'disputed' ? 3_000 : 2_500 };
    await updateEntry(database, first.syncId, local);
    const requests = [];
    globalThis.testEntryFetch = (_url, { body }) => {
      const request = JSON.parse(body);
      requests.push(request);
      if (request.expectedVersion === 0) {
        return Response.json({
          code: 'ENTRY_VERSION_CONFLICT',
          serverEntry: { ...remote, title: first.title, amount: '40' },
        }, { status: 409 });
      }
      return Response.json({ id: 1, version: 2, syncId: first.syncId });
    };
    assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
    if (mode === 'disputed') {
      const conflicts = await listSyncConflicts(database);
      assert.equal(conflicts.length, 1);
      await resolveEntrySyncConflict(database, conflicts[0], 'server');
      assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
    }
    assert.equal(requests.length, 2);
    assert.equal(requests[1].expectedVersion, 1);
    assert.equal(requests[1].description, 'Phone note');
    assert.equal(requests[1].amount, 40);
    assert.equal((await getEntryBySyncId(database, first.syncId)).description, 'Phone note');
    assert.equal(pending(), 0);
    assert.equal(balance(), 5_000);
  });
}

test('merges an account name edited on the server with a note edited locally', async (t) => {
  const { account, database, sqlite, pending } = await createFixture(t);
  sqlite.exec('UPDATE accounts SET server_id = 1, server_version = 0');
  await updateAccount(database, account.syncId, {
    name: account.name, description: 'Local note', iconKey: 'cash', iconColor: null, isHidden: 0,
  });
  const downloadId = randomUUID();
  const server = {
    id: 1, syncId: account.syncId, name: 'Cash on server', description: null,
    currencyCode: 'EUR', iconKey: 'cash', archivedAt: null, shared: false, amount: 65, version: 1,
  };
  let merged;
  globalThis.testEntryFetch = (url, { body }) => {
    if (url.endsWith('/sync/downloads')) return Response.json({ downloadId, itemCount: 1, mode: 'FULL' });
    if (url.includes(`/sync/downloads/${downloadId}?`)) {
      return Response.json({ downloadId, mode: 'FULL', nextAfter: null, nextCursor: downloadId,
        items: [{ action: 'UPSERT', position: 1, entityType: 'ACCOUNT', syncId: server.syncId, data: server }],
      });
    }
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    const payload = JSON.parse(body);
    if (payload.expectedVersion === 0) return Response.json({ message: 'Version conflict' }, { status: 409 });
    merged = payload;
    return Response.json({ syncId: account.syncId, id: 1, version: 2 });
  };
  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.equal(pending(), 0);
  assert.equal(merged.expectedVersion, 1);
  assert.equal(merged.name, 'Cash on server');
  assert.equal(merged.description, 'Local note');
  assert.equal((await getAccountBySyncId(database, account.syncId)).name, 'Cash on server');
});

test('downloads an independent expense and its balance while an unrelated conflict is parked', async (t) => {
  const fixture = await createFixture(t);
  const { database, sqlite, account, first, input, remote, pending, balance } = fixture;
  const cursor = randomUUID();
  sqlite.prepare('UPDATE sync_state SET initial_sync_complete = 1, download_cursor = ?').run(cursor);
  sqlite.exec('UPDATE accounts SET server_id = 1, server_version = 0');
  await updateEntry(database, first.syncId, { ...input, amountMinor: 3_000 });
  fixture.mockServer();
  const parked = await readConflict(database);
  const downloadId = randomUUID();
  const otherAccount = randomUUID();
  const otherExpense = randomUUID();
  const accountData = { id: 1, syncId: account.syncId, version: 1, name: account.name, description: null,
    currencyCode: 'EUR', iconKey: 'cash', archivedAt: null, shared: false, amount: 50 };
  const rows = [
    ['ACCOUNT', accountData],
    ['ACCOUNT', { ...accountData, id: 2, syncId: otherAccount, name: 'Remote savings', amount: 90 }],
    ['ENTRY', { ...remote, amount: 40 }],
    ['ENTRY', { ...remote, id: 3, syncId: otherExpense, accountSyncId: otherAccount, amount: 10 }],
  ];
  globalThis.testEntryFetch = (url, { body }) => {
    if (url.endsWith('/sync/downloads')) {
      assert.equal(JSON.parse(body).cursor, cursor);
      return Response.json({ downloadId, itemCount: rows.length, mode: 'DELTA' });
    }
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    return Response.json({ downloadId, mode: 'DELTA', nextAfter: null, nextCursor: downloadId,
      items: rows.map(([entityType, data], index) => ({
        action: 'UPSERT', position: index + 1, entityType, syncId: data.syncId, data,
      })),
    });
  };
  const readCursor = () => sqlite.prepare('SELECT download_cursor AS cursor FROM sync_state').get().cursor;
  assert.equal(await downloadProfileBudgetChanges(database, {}), true);
  assert.equal(pending(), 1);
  assert.equal(readCursor(), cursor);
  assert.equal((await getEntryBySyncId(database, first.syncId)).amountMinor, 3_000);
  assert.equal(balance(), 6_000);
  assert.equal((await getEntryBySyncId(database, otherExpense)).amountMinor, 1_000);
  assert.equal((await getAccountBySyncId(database, otherAccount)).balanceMinor, 9_000);
  await resolveEntrySyncConflict(database, parked, 'server');
  assert.equal(await downloadProfileBudgetChanges(database, {}), true);
  assert.equal(readCursor(), downloadId);
  assert.equal(pending(), 0);
  assert.equal(balance(), 5_000);
  assert.equal((await getAccountBySyncId(database, otherAccount)).openingBalanceMinor, 10_000);
});

test('merges a server-side transfer amount with the local note and updates both balances', async (t) => {
  const { account, database, sqlite, pending, balance } = await createFixture(t);
  sqlite.exec('UPDATE accounts SET server_id = 1, server_version = 0');
  const destination = await createAccount(database, {
    name: 'Savings', description: null, currencyCode: 'EUR', iconKey: 'cash',
    iconColor: null, openingBalanceMinor: 0, isHidden: 0,
  });
  const input = {
    fromAccountSyncId: account.syncId, toAccountSyncId: destination.syncId,
    amountMinor: 500, targetAmountMinor: null, dateTime: new Date(2026, 9, 19, 12), description: '',
  };
  await createTransfer(database, input);
  const syncId = sqlite.prepare('SELECT sync_id AS id FROM transfers').get().id;
  sqlite.prepare('UPDATE accounts SET server_id = 2, server_version = 0 WHERE sync_id = ?').run(destination.syncId);
  sqlite.exec('UPDATE transfers SET server_id = 1, server_version = 0; DELETE FROM sync_outbox');
  await updateTransfer(database, syncId, { ...input, description: 'Local transfer note' });

  const accountData = { id: 1, syncId: account.syncId, version: 1, name: account.name, description: null,
    currencyCode: 'EUR', iconKey: 'cash', archivedAt: null, shared: false, amount: 57 };
  const rows = [
    ['ACCOUNT', accountData],
    ['ACCOUNT', { ...accountData, syncId: destination.syncId, id: 2, name: destination.name, amount: 8 }],
    ['TRANSFER', {
      syncId, id: 1, version: 1, fromAccountSyncId: account.syncId, toAccountSyncId: destination.syncId,
      amount: 8, targetAmount: 8, fromAccountOwned: true, toAccountOwned: true,
      sourceCurrencyCode: 'EUR', targetCurrencyCode: 'EUR', dateTime: '2026-10-19T12:00:00', description: null,
    }],
  ];
  const downloadId = randomUUID();
  let merged;
  globalThis.testEntryFetch = (url, { body }) => {
    if (url.endsWith('/sync/downloads')) return Response.json({ downloadId, itemCount: rows.length, mode: 'FULL' });
    if (url.includes(`/sync/downloads/${downloadId}?`)) {
      return Response.json({ downloadId, mode: 'FULL', nextAfter: null, nextCursor: downloadId,
        items: rows.map(([entityType, data], index) => ({
          action: 'UPSERT', position: index + 1, entityType, syncId: data.syncId, data,
        })),
      });
    }
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    const payload = JSON.parse(body);
    if (payload.expectedVersion === 0) return Response.json({ message: 'Version conflict' }, { status: 409 });
    merged = payload;
    return Response.json({ syncId, id: 1, version: 2 });
  };
  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.equal(pending(), 0);
  assert.equal(merged.expectedVersion, 1);
  assert.equal(Number(merged.amount), 8);
  assert.equal(Number(merged.targetAmount), 8);
  assert.equal(merged.description, 'Local transfer note');
  assert.equal(balance(), 5_700);
  assert.equal((await getAccountBySyncId(database, destination.syncId)).balanceMinor, 800);
});

const { listPreferenceConflicts, resolvePreferenceConflict, syncBudgetPreferences } =
  await import('../src/services/budget-preferences.ts');
const { saveAccountOrder } = await import('../src/repositories/account-repository.ts');
const { saveCategoryOrder, getCategories } = await import('../src/repositories/category-repository.ts');

function preferenceServer(settings = {}) {
  let revision = 0;
  globalThis.testEntryFetch = (url, { method, body }) => {
    assert.ok(url.endsWith('/api/budget-preferences'));
    if (method === 'PUT') {
      const request = JSON.parse(body);
      if (request.revision !== String(revision)) return Response.json({}, { status: 409 });
      Object.assign(settings, request.settings);
      revision++;
    }
    return Response.json({ revision: String(revision), settings });
  };
  return {
    settings,
    edit(changes) {
      Object.assign(settings, changes);
      revision++;
    },
  };
}

test('budget appearance goes both ways, preserves resets and imports old local choices only once', async (t) => {
  const { database, account, category, sqlite } = await createFixture(t);
  sqlite.exec('UPDATE accounts SET server_id = 1, server_version = 0');
  sqlite.exec('UPDATE categories SET server_id = 1, server_version = 0');
  const accountColor = `account:${account.syncId}:color`;
  const hidden = `account:${account.syncId}:hidden`;
  const categoryColor = `category:${category.syncId}:color`;
  const icon = `category:${category.syncId}:icon`;
  sqlite.prepare('UPDATE accounts SET icon_color = ? WHERE sync_id = ?').run('#365BBC', account.syncId);
  sqlite.exec('DELETE FROM budget_preferences_dirty');
  const remote = preferenceServer({ [categoryColor]: '#397B55' });
  await syncBudgetPreferences(database, {});
  assert.equal(remote.settings[accountColor], '#365BBC');
  assert.equal((await getCategoryBySyncId(database, category.syncId)).iconColor, '#397B55');
  await updateAccount(database, account.syncId, {
    ...account, iconColor: null, isHidden: 1,
  });
  remote.edit({ [icon]: 'food' });
  await syncBudgetPreferences(database, {});
  assert.equal(remote.settings[accountColor], null);
  assert.equal(remote.settings[hidden], true);
  assert.equal((await getCategoryBySyncId(database, category.syncId)).iconKey, 'food');
  remote.edit({ [hidden]: false, [categoryColor]: null });
  await syncBudgetPreferences(database, {});
  assert.equal((await getAccountBySyncId(database, account.syncId)).isHidden, 0);
  assert.equal((await getCategoryBySyncId(database, category.syncId)).iconColor, null);
  assert.deepEqual(await listPreferenceConflicts(database), []);
});

test('order preserves a local rearrangement when the server adds an account, and parks competing changes', async (t) => {
  const { database, account, sqlite } = await createFixture(t);
  const b = await createAccount(database, { ...account, name: 'Savings' });
  const c = await createAccount(database, { ...account, name: 'Travel' });
  sqlite.exec('UPDATE accounts SET server_id = rowid, server_version = 0');
  const key = 'order:account';
  const original = [account.syncId, b.syncId, c.syncId];
  const remote = preferenceServer({ [key]: original });
  await syncBudgetPreferences(database, {});
  const newId = randomUUID();
  await saveAccountOrder(database, [b.syncId, account.syncId, c.syncId]);
  remote.edit({ [key]: [...original, newId] });
  await syncBudgetPreferences(database, {});
  assert.deepEqual(remote.settings[key], [b.syncId, account.syncId, c.syncId, newId]);

  await saveAccountOrder(database, [account.syncId, c.syncId, b.syncId]);
  remote.edit({ [key]: [c.syncId, b.syncId, account.syncId, newId] });
  await syncBudgetPreferences(database, {});
  const [conflict] = await listPreferenceConflicts(database);
  assert.equal(conflict.key, key);
  await resolvePreferenceConflict(database, conflict, 'local', {});
  await syncBudgetPreferences(database, {});
  assert.deepEqual(remote.settings[key], [account.syncId, c.syncId, b.syncId, newId]);
  assert.deepEqual(await listPreferenceConflicts(database), []);
});

test('category order synchronizes within its income or expense group', async (t) => {
  const { database, category, sqlite } = await createFixture(t);
  const custom = await createCategory(database, { ...category, name: 'Vacation' });
  const income = await createCategory(database, { ...category, name: 'Salary', type: 'INCOME' });
  sqlite.exec('UPDATE categories SET server_id = rowid, server_version = 0');
  const remote = preferenceServer();
  await syncBudgetPreferences(database, {});
  await saveCategoryOrder(database, 'EXPENSE', [custom.syncId, category.syncId]);
  await syncBudgetPreferences(database, {});
  assert.deepEqual(remote.settings['order:EXPENSE'], [custom.syncId, category.syncId]);
  remote.edit({ 'order:EXPENSE': [category.syncId, custom.syncId] });
  await syncBudgetPreferences(database, {});
  assert.deepEqual((await getCategories(database, 'EXPENSE')).map(({ syncId }) => syncId), [category.syncId, custom.syncId]);
  assert.deepEqual((await getCategories(database, 'INCOME')).map(({ syncId }) => syncId), [income.syncId]);
});

test('recovers a stored personal edit rejected for an open shared account and retries the same timed request', async (t) => {
  const { database, first, input, pending } = await createFixture(t);
  await updateEntry(database, first.syncId, { ...input, amountMinor: 3_000 });
  const queued = await claimNextSyncCommand(database);
  const timedPath = queued.request.path.replace('/api/sync/', '/api/sync/timed/');
  const calls = [];
  globalThis.testEntryFetch = (url, { method, body }) => {
    calls.push({ path: new URL(url).pathname, method, body });
    if (calls.length === 1) {
      return Response.json({
        message: 'Shared accounts require the online API; queued personal commands are not allowed',
      }, { status: 409 });
    }
    if (calls.length === 2) throw new Error('Response lost');
    return Response.json({ id: 1, syncId: first.syncId, version: 1 });
  };

  await assert.rejects(uploadBudgetChanges(database, {}, () => true));
  assert.equal(pending(), 1);
  assert.equal(calls[0].body, queued.request.body);
  assert.equal(calls[1].path, timedPath);
  assert.equal(calls[1].method, 'PUT');
  assert.deepEqual(JSON.parse(calls[1].body), {
    mutation: JSON.parse(queued.request.body),
    eventTime: { createdAt: null, occurredAt: queued.createdAt },
  });
  assert.equal(await uploadBudgetChanges(database, {}, () => true), 'complete');
  assert.deepEqual(calls[2], calls[1]);
  assert.equal(pending(), 0);
  assert.equal((await getEntryBySyncId(database, first.syncId)).amountMinor, 3_000);
});

test('downloaded backup history is read-only and keeps the original instant and opening amount', async t => {
  const { database, sqlite, account } = await createFixture(t);
  const transfer = randomUUID();
  const cursor = randomUUID();
  sqlite.prepare('UPDATE sync_state SET initial_sync_complete=1,download_cursor=?').run(randomUUID());
  const rows = [
    { entityType: 'ACCOUNT', data: { id: 8, syncId: account.syncId, version: 1, name: account.name,
      currencyCode: 'EUR', iconKey: 'cash', archivedAt: null, shared: false, amount: 62.5, description: null } },
    { entityType: 'TRANSFER', data: { id: 9, syncId: transfer, version: 0, fromAccountOwned: true,
      toAccountOwned: false, fromAccountSyncId: account.syncId, toAccountSyncId: null,
      historyInstant: '2024-01-03T10:00:00+00:00', dateTime: '2024-01-03T10:00:00', description: null,
      amount: 2.5, targetAmount: 2.5, crossBudget: true, readOnly: true } },
  ];
  globalThis.testEntryFetch = url => {
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    if (url.endsWith('/sync/downloads')) return Response.json({ downloadId: cursor, itemCount: 2, mode: 'DELTA' });
    return Response.json({ downloadId: cursor, mode: 'DELTA', nextAfter: null, nextCursor: cursor,
      items: rows.map((r, i) => ({ ...r, position: i + 1, syncId: r.data.syncId, action: 'UPSERT' })) });
  };
  await downloadProfileBudgetChanges(database, {});
  const [record] = await getTransferHistory(database, { accountSyncIds: [] });
  assert.equal(record.syncId, transfer);
  assert.equal(record.disclosedDirection, 'OUTGOING');
  assert.equal(record.dateTime, '2024-01-03T10:00:00.000Z');
  assert.equal(record.participant, undefined);
  const saved = await getAccountBySyncId(database, account.syncId);
  assert.equal(saved.openingBalanceMinor, 10000);
  assert.equal(saved.balanceMinor, 6250);
});

for (const [count, dropAt] of [[1, 1], [25, 11]]) {
  test(`lost response at command ${dropAt} of ${count} survives reopening SQLite`, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'queue-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const f = await createFixture(t, join(dir, 'profile.db'));
    const ids = [];
    for (let i = 0; i < count; i++) {
      const row = await createEntry(f.database, {
        ...f.input, amountMinor: 2500 / count, title: 'Item ' + i, type: 'EXPENSE', timedSync: true,
      });
      ids.push(row.syncId);
    }
    const calls = [];
    const receipts = new Map();
    globalThis.testEntryFetch = async (url, { method, body }) => {
      calls.push({ url, method, body });
      const id = JSON.parse(body).mutation.syncId;
      assert.ok(ids.includes(id));
      if (!receipts.has(url)) receipts.set(url, { syncId: id, id: 33 + ids.indexOf(id), version: 0 });
      if (calls.length === dropAt) throw Error('lost response');
      return Response.json(receipts.get(url));
    };
    const send = () => uploadBudgetChanges(f.database, {}, () => true);
    if (count > 1) assert.equal(await send(), 'more');
    await assert.rejects(send(), /lost response/);
    f.reopen();
    assert.equal(f.pending(), count - dropAt + 1);
    if (count > 1) assert.equal(await send(), 'more');
    assert.equal(await send(), 'complete');
    assert.equal(await send(), 'complete');
    assert.equal(calls.length, count + 1);
    assert.deepEqual(calls[dropAt - 1], calls[dropAt]);
    assert.deepEqual(new Set([...receipts.values()].map(row => row.syncId)), new Set(ids));
    assert.equal(f.pending(), 0);
    assert.equal(f.balance(), 4000);
  });
}

for (const action of ['edit', 'delete']) {
  test(action + ' while the initial create is awaiting acknowledgement', async t => {
    const f = await createFixture(t);
    const entry = await createEntry(f.database, { ...f.input, type: 'EXPENSE' });
    const calls = [];
    globalThis.testEntryFetch = async (url, { body, method }) => {
      const payload = JSON.parse(body);
      calls.push({ method, payload });
      if (calls.length === 1) {
        if (action === 'edit') await updateEntry(f.database, entry.syncId, { ...f.input, amountMinor: 1500 });
        else await deleteEntry(f.database, entry.syncId);
      }
      if (url.endsWith('/delete')) return Response.json({ syncId: entry.syncId, deleted: true });
      return Response.json({ id: 33, syncId: entry.syncId, version: calls.length - 1 });
    };
    for (let i = 0; i < 2; i++) await uploadBudgetChanges(f.database, {}, () => true);
    assert.deepEqual(calls.map(c => c.method), ['POST', action === 'edit' ? 'PUT' : 'POST']);
    assert.equal(calls[1].payload.expectedVersion, 0);
    if (action === 'edit') assert.equal(Number(calls[1].payload.amount), 15);
    assert.equal(f.balance(), action === 'edit' ? 5000 : 6500);
    assert.equal(f.pending(), 0);
  });
}

test('expired session and repeated outages retain exactly the same queued command', async t => {
  const f = await createFixture(t);
  const entry = await createEntry(f.database, { ...f.input, type: 'EXPENSE' });
  const calls = [];
  globalThis.testEntryFetch = async (url, { body }) => {
    calls.push({ url, body });
    if (calls.length === 2) return Response.json({}, { status: 401 });
    if (calls.length < 4) throw Error('Disconnected');
    return Response.json({ id: 3, syncId: entry.syncId, version: 0 });
  };
  const upload = () => uploadBudgetChanges(f.database, {}, () => true);
  for (let i = 0; i < 3; i++) {
    await assert.rejects(upload(), i === 1 ? { status: 401 } : undefined);
    assert.equal(f.pending(), 1);
  }
  assert.equal(await upload(), 'complete');
  assert.equal(calls.length, 4);
  for (const call of calls) assert.deepEqual(call, calls[0]);
  assert.equal(f.balance(), 4000);
});

test('three independent SQLite profiles converge after interrupted initial download', async t => {
  const { initializeProfileBudget } = await import('../src/services/initialize-profile-budget.ts');
  const account = randomUUID(), category = randomUUID();
  const items = [
    ['ACCOUNT', { syncId: account, name: 'Cash', currencyCode: 'EUR', iconKey: 'cash', shared: false,
      archivedAt: null, description: null, amount: 75 }],
    ['CATEGORY', { syncId: category, name: 'Food', type: 'EXPENSE', readOnly: false }],
    ['ENTRY', { syncId: randomUUID(), title: 'Lunch', amount: 25, type: 'EXPENSE', description: null,
      dateTime: '2024-02-29T12:00:00', accountSyncId: account, categorySyncId: category }],
  ].map(([entityType, data], i) => ({ entityType, syncId: data.syncId, position: i + 1,
    action: 'UPSERT', data: { ...data, id: i + 1, version: 1 } }));
  let downloadId, interrupted = true, started = 0;
  globalThis.testEntryFetch = async url => {
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    if (url.endsWith('/downloads')) {
      started++;
      downloadId = randomUUID();
      return Response.json({ mode: 'FULL', downloadId, itemCount: items.length });
    }
    const last = url.endsWith('after=2');
    if (last && interrupted) throw Error('Network lost on page two');
    return Response.json({ mode: 'FULL', downloadId, nextAfter: last ? null : 2,
      nextCursor: last ? downloadId : null, items: last ? items.slice(2) : items.slice(0, 2) });
  };
  for (let i = 0; i < 3; i++) {
    const { database, sqlite } = await createFixture(t, ':memory:', true);
    const run = () => initializeProfileBudget(database, {});
    if (interrupted) {
      await assert.rejects(run(), /Network lost/);
      assert.equal(sqlite.prepare('SELECT count(*) n FROM accounts').get().n, 0);
      assert.equal(sqlite.prepare('SELECT initial_sync_complete n FROM sync_state').get().n, 0);
      interrupted = false;
    }
    await run();
    await run();
    const row = sqlite.prepare('SELECT * FROM accounts').get();
    assert.deepEqual([row.sync_id, row.opening_balance_minor, row.balance_minor], [account, 10000, 7500]);
    assert.deepEqual(sqlite.prepare('SELECT sync_id FROM entries').all().map(r => r.sync_id), [items[2].syncId]);
    assert.equal(sqlite.prepare('SELECT download_cursor FROM sync_state').get().download_cursor, downloadId);
  }
  assert.equal(started, 4);
});

test('currency precision, safe integer bounds and exact accumulated cents', async () => {
  const { currencyFractionDigits, parseAmountToMinor, rateFromAmounts } = await import('../src/utils/money.ts');
  assert.deepEqual(['JPY', 'EUR', 'KWD'].map(currencyFractionDigits), [0, 2, 3]);
  assert.equal(parseAmountToMinor('1.1', 0), null);
  assert.equal(parseAmountToMinor('1,001', 3), 1001);
  assert.equal(parseAmountToMinor('90071992547409.91', 2), Number.MAX_SAFE_INTEGER);
  assert.equal(parseAmountToMinor('90071992547409.92', 2), null);
  assert.equal(rateFromAmounts(100, 'EUR', 160, 'JPY'), 160);
  assert.equal(Array.from({ length: 10000 }, () => parseAmountToMinor('0.01', 2))
    .reduce((a, b) => a + b), 10000);
});

test('cross-currency transfer, zero and negative balances, edit and reversal leave expense totals intact', async t => {
  const { deleteTransfer } = await import('../src/repositories/transfer-repository.ts');
  const { getEntries } = await import('../src/repositories/entry-repository.ts');
  const f = await createFixture(t);
  const yen = await createAccount(f.database, {
    name: 'Yen', description: null, currencyCode: 'JPY', iconKey: 'cash', iconColor: null,
    openingBalanceMinor: 0, isHidden: 0,
  });
  const input = { fromAccountSyncId: f.account.syncId, toAccountSyncId: yen.syncId,
    amountMinor: 6500, targetAmountMinor: 10400, dateTime: new Date(2024, 1, 29, 12), description: '' };
  const check = async (eur, jpy) => {
    assert.equal(f.balance(), eur);
    assert.equal(f.sqlite.prepare("SELECT balance_minor AS n FROM accounts WHERE currency_code='JPY'").get().n, jpy);
    const expenses = await getEntries(f.database, { type: 'EXPENSE' });
    assert.equal(expenses.reduce((n, e) => n + e.amountMinor, 0), 3500);
    assert.equal((await getEntries(f.database, { type: 'INCOME' })).length, 0);
  };
  await createTransfer(f.database, input);
  const id = f.sqlite.prepare('SELECT sync_id FROM transfers').get().sync_id;
  await check(0, 10400);
  await updateTransfer(f.database, id, { ...input, amountMinor: 7000, targetAmountMinor: 11200 });
  await check(-500, 11200);
  await deleteTransfer(f.database, id);
  await check(6500, 0);
});

test('local day boundaries include leap day, DST changes and year rollover exactly once', async t => {
  const { periodBounds, localDateKey } = await import('../src/utils/entry-period.ts');
  const { getEntries } = await import('../src/repositories/entry-repository.ts');
  const f = await createFixture(t);
  for (const [day, next] of [['2024-02-29','2024-03-01'], ['2024-03-31','2024-04-01'],
    ['2024-10-27','2024-10-28'], ['2024-12-31','2025-01-01']]) {
    const bounds = periodBounds({ kind: 'range', from: day, through: day }, new Date(2025, 1, 1));
    assert.deepEqual([localDateKey(bounds.from), localDateKey(bounds.to)], [day, next]);
    for (const dateTime of [bounds.from, new Date(bounds.to.getTime() - 1000), bounds.to]) {
      await createEntry(f.database, { ...f.input, dateTime, title: day, type: 'EXPENSE' });
    }
    const rows = await getEntries(f.database, { ...bounds, type: 'EXPENSE' });
    assert.equal(rows.filter(row => row.title === day).length, 2);
  }
});

test('a late completion cannot release a newer save or re-enable navigation after detach', async () => {
  const { beginSave, saving } = await import('../src/services/pending-save.ts');
  let visible = true;
  const first = beginSave('entry', () => visible);
  assert.equal(beginSave('entry', () => true), undefined);
  visible = false;
  await Promise.resolve();
  assert.equal(first.visible(), false);
  first.finish();
  const next = beginSave('entry', () => true);
  first.finish();
  assert.equal(saving('entry'), true);
  next.finish();
  assert.equal(saving('entry'), false);
});

test('three SQLite clients reconcile competing offline edits and receive a renamed category', async t => {
  const { initializeProfileBudget } = await import('../src/services/initialize-profile-budget.ts');
  const account = { id: 1, syncId: randomUUID(), version: 0, name: 'Cash', currencyCode: 'EUR',
    iconKey: 'cash', shared: false, description: null, archivedAt: null, amount: 75 };
  const category = { id: 2, syncId: randomUUID(), version: 0, name: 'Food', type: 'EXPENSE', readOnly: false };
  const entry = { id: 3, syncId: randomUUID(), version: 0, title: 'Lunch', amount: 25, type: 'EXPENSE',
    description: null, accountSyncId: account.syncId, categorySyncId: category.syncId,
    dateTime: '2024-02-29T12:00:00', currencyCode: 'EUR', accountName: 'Cash', categoryName: 'Food' };
  const pages = new Map();
  let accepted = 0;
  globalThis.testEntryFetch = async (url, { body }) => {
    if (url.endsWith('/complete')) return new Response(null, { status: 204 });
    if (url.endsWith('/downloads')) {
      const mode = JSON.parse(body).cursor ? 'DELTA' : 'FULL';
      const downloadId = randomUUID();
      const items = [account, category, entry].map((data, i) => ({
        position: i + 1, action: 'UPSERT', entityType: ['ACCOUNT','CATEGORY','ENTRY'][i],
        syncId: data.syncId, data: { ...data },
      }));
      pages.set(downloadId, { mode, downloadId, items, nextAfter: null, nextCursor: downloadId });
      return Response.json({ mode, downloadId, itemCount: items.length });
    }
    if (url.includes('/downloads/')) return Response.json(pages.get(new URL(url).pathname.split('/').pop()));
    const payload = JSON.parse(body);
    assert.equal(payload.syncId, entry.syncId);
    if (payload.expectedVersion !== entry.version)
      return Response.json({ code: 'ENTRY_VERSION_CONFLICT', serverEntry: { ...entry, amount: String(entry.amount), lastEditedBy: { id: 42, username: 'owner' } } }, { status: 409 });
    accepted++;
    entry.amount = payload.amount;
    entry.version++;
    account.amount = 100 - entry.amount;
    account.version++;
    return Response.json(entry);
  };
  const devices = await Promise.all([0, 1, 2].map(() => createFixture(t, ':memory:', true)));
  await Promise.all(devices.map(d => initializeProfileBudget(d.database, {})));
  await Promise.all(devices.slice(0, 2).map((d, i) => updateEntry(d.database, entry.syncId, {
    title: entry.title, accountSyncId: account.syncId, categorySyncId: category.syncId,
    amountMinor: 3000 + 500 * i, dateTime: new Date(entry.dateTime), description: null,
  })));
  const upload = d => uploadBudgetChanges(d.database, {}, () => true);
  await Promise.all(devices.map(upload));
  const conflicts = await Promise.all(devices.map(d => listSyncConflicts(d.database)));
  assert.equal(accepted, 1);
  assert.equal(conflicts.flat().length, 1);
  const loser = conflicts.findIndex(rows => rows.length === 1);
  await resolveEntrySyncConflict(devices[loser].database, conflicts[loser][0], 'server');
  category.name = 'Meals';
  category.version++;
  await Promise.all(devices.map(d => downloadProfileBudgetChanges(d.database, {})));
  for (const { sqlite } of devices) {
    assert.equal(sqlite.prepare('SELECT amount_minor n FROM entries').get().n, entry.amount * 100);
    assert.equal(sqlite.prepare('SELECT balance_minor n FROM accounts').get().n, 10000 - entry.amount * 100);
    assert.equal(sqlite.prepare('SELECT name FROM categories WHERE sync_id=?').get(category.syncId).name, 'Meals');
    assert.equal(sqlite.prepare('SELECT count(*) n FROM sync_outbox').get().n, 0);
  }
});

test('moving an expense between accounts debits and credits exactly once', async t => {
  const f = await createFixture(t);
  const target = await createAccount(f.database, {
    name: 'Wallet', description: null, currencyCode: 'EUR', iconKey: 'cash', iconColor: null,
    openingBalanceMinor: 1000, isHidden: 0,
  });
  const balances = () => f.sqlite.prepare('SELECT balance_minor amount FROM accounts ORDER BY name').all().map(r => r.amount);
  await updateEntry(f.database, f.first.syncId, { ...f.input, accountSyncId: target.syncId });
  assert.deepEqual(balances(), [9000, -1500]);
  await updateEntry(f.database, f.first.syncId, { ...f.input, accountSyncId: target.syncId, amountMinor: 1000 });
  assert.deepEqual(balances(), [9000, 0]);
  await deleteEntry(f.database, f.first.syncId);
  assert.deepEqual(balances(), [9000, 1000]);
});

async function batchFixture(t, count) {
  const f = await createFixture(t);
  for (let i = 0; i < count; i++) await createEntry(f.database, { ...f.input, type: 'EXPENSE', title: 'Meal ' + i });
  const policy = { limit: 100 };
  const upload = () => uploadBudgetChanges(f.database, {}, () => true, undefined, undefined, policy);
  const receipts = new Map();
  function reply(body) {
    const data = JSON.parse(body);
    const { syncId } = data.mutation ?? data;
    if (!receipts.has(syncId)) receipts.set(syncId, { id: 100 + receipts.size, syncId, version: 0 });
    return receipts.get(syncId);
  }
  function results(commands) {
    return commands.map(({ commandId, body }) => ({ commandId, status: 201, body: JSON.stringify(reply(body)) }));
  }
  return { ...f, policy, upload, reply, results };
}

test('upload caps a batch at 100 and immediately sends a lone remaining command', async t => {
  const f = await batchFixture(t, 101);
  const paths = [];
  globalThis.testEntryFetch = (url, { body }) => {
    paths.push(new URL(url).pathname);
    const { commands } = JSON.parse(body);
    if (!commands) return Response.json(f.reply(body));
    assert.equal(commands.length, 100);
    assert.match(commands[0].action, /^POST (timed\/)?entries$/);
    return Response.json(f.results(commands));
  };
  assert.equal(await f.upload(), 'more');
  assert.equal(f.pending(), 1);
  assert.equal(await f.upload(), 'complete');
  assert.equal(paths.length, 2);
  assert.equal(paths[0], '/api/sync/batch');
  assert.equal(f.pending(), 0);
});

test('lost reply shrinks batch and preserves command IDs and bytes, invalid reply removes nothing', async t => {
  const f = await batchFixture(t, 4);
  let original;
  globalThis.testEntryFetch = (_, { body }) => {
    original = JSON.parse(body).commands;
    f.results(original);
    return Response.json({}, { status: 504 });
  };
  await assert.rejects(f.upload());
  assert.equal(f.policy.limit, 2);
  globalThis.testEntryFetch = (_, { body }) => Response.json(f.results(JSON.parse(body).commands).reverse());
  await assert.rejects(f.upload(), /Invalid sync batch/);
  assert.equal(f.pending(), 4);
  globalThis.testEntryFetch = (_, { body }) => {
    const { commands } = JSON.parse(body);
    assert.deepEqual(commands, original.splice(0, 2));
    return Response.json(f.results(commands));
  };
  assert.equal(await f.upload(), 'more');
  assert.equal(await f.upload(), 'complete');
  assert.equal(f.pending(), 0);
});

for (const legacy of [true, false]) {
  test(legacy ? 'legacy backend falls back to single requests' : 'retry only the rejected item', async t => {
    const f = await batchFixture(t, 3);
    const singles = [];
    let batch;
    globalThis.testEntryFetch = (_, { body }) => {
      const { commands } = JSON.parse(body);
      if (!commands) {
        singles.push(body);
        return Response.json(f.reply(body));
      }
      batch = commands;
      if (legacy) return Response.json({}, { status: 404 });
      const results = f.results(commands);
      results[1] = { commandId: commands[1].commandId, status: 409 };
      return Response.json(results);
    };
    assert.equal(await f.upload(), 'complete');
    assert.deepEqual(singles, legacy ? batch.map(c => c.body) : [batch[1].body]);
    assert.equal(f.pending(), 0);
  });
}

test('leaving the profile while a batch is in flight keeps the queue for safe replay', async t => {
  const f = await batchFixture(t, 3);
  let active = true;
  let sent;
  globalThis.testEntryFetch = (_, { body }) => {
    sent = body;
    active = false;
    return Response.json(f.results(JSON.parse(body).commands));
  };
  await uploadBudgetChanges(f.database, {}, () => active, undefined, undefined, f.policy);
  assert.equal(f.pending(), 3);
  globalThis.testEntryFetch = (_, { body }) => {
    assert.equal(body, sent);
    return Response.json(f.results(JSON.parse(body).commands));
  };
  assert.equal(await f.upload(), 'complete');
  assert.equal(f.pending(), 0);
});

test('display preferences share the existing revision, retry conflicts and skip older servers', async t => {
  const { database } = await createFixture(t);
  let supported = false;
  let revision = 0;
  let writes = 0;
  let accepted = null;
  const settings = {};
  globalThis.testEntryFetch = (url, { method, body }) => {
    assert.ok(url.endsWith('/api/budget-preferences'));
    if (method === 'PUT') {
      const request = JSON.parse(body);
      assert.equal(request.revision, String(revision));
      if (Object.hasOwn(request.settings, 'display:plainBackground')) {
        assert.ok(supported);
        if (++writes === 1) {
          revision++;
          settings['display:sectorOrder'] = 'amountAscending';
          return Response.json({}, { status: 409 });
        }
      }
      Object.assign(settings, request.settings);
      revision++;
    }
    return Response.json({ revision: String(revision), settings, displaySupported: supported });
  };
  const prepare = async () => ({
    patch: { 'display:plainBackground': true },
    confirm: async value => { accepted = value; },
  });
  await syncBudgetPreferences(database, {}, prepare);
  assert.equal(accepted, null);
  assert.equal(writes, 0);
  supported = true;
  await syncBudgetPreferences(database, {}, prepare);
  assert.equal(writes, 2);
  assert.equal(accepted['display:plainBackground'], true);
  assert.equal(accepted['display:sectorOrder'], 'amountAscending');
});
