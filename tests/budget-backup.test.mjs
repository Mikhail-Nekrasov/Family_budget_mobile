import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const mocks = {
  'expo-crypto': `import { createHash, randomUUID } from 'node:crypto';
    export { randomUUID };
    export const CryptoDigestAlgorithm = { SHA256: 'sha256' };
    export async function digestStringAsync(algorithm, value) { return createHash(algorithm).update(value).digest('hex'); }`,
  '@/api/api-client': 'export function apiRequest(...args){ if (globalThis.bulkApi) return globalThis.bulkApi(...args); throw new Error("No network during import"); }',
  '@/api/api-error': 'export class ApiError extends Error {}',
  '@/services/group-snapshot-cache': 'export async function readGroupCache(db){ return db.groups; }',
};
registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(mocks[name]) };
    if (name.startsWith('@/')) return { shortCircuit: true, url: new URL('../src/' + name.slice(2) + '.ts', import.meta.url).href };
    if (name.startsWith('.') && context.parentURL?.endsWith('.ts') && !name.endsWith('.ts')) {
      return next(name + '.ts', context);
    }
    return next(name, context);
  },
});
const { initializeDatabase } = await import('../src/database/initialize-database.ts');
const { exportBudget, previewBudget, restoreBudget, StaleBackup } = await import('../src/repositories/backup-repository.ts');
const { buildSyncCommandRequest } = await import('../src/api/sync-command-request.ts');

async function database(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  const db = {
    execAsync: async q => sql.exec(q),
    runAsync: async (q, ...args) => sql.prepare(q).run(...args.flat()),
    getFirstAsync: async (q, ...args) => sql.prepare(q).get(...args.flat()) ?? null,
    getAllAsync: async (q, ...args) => sql.prepare(q).all(...args.flat()),
    async withExclusiveTransactionAsync(fn) {
      sql.exec('BEGIN EXCLUSIVE');
      try { await fn(db); sql.exec('COMMIT'); }
      catch (error) { sql.exec('ROLLBACK'); throw error; }
    },
    withTransactionAsync: fn => db.withExclusiveTransactionAsync(fn),
  };
  await initializeDatabase(db);
  return db;
}

async function fixture(t) {
  const db = await database(t);
  const a = crypto.randomUUID(), b = crypto.randomUUID(), c = crypto.randomUUID();
  await db.runAsync("INSERT INTO accounts(sync_id,name,currency_code,icon_key,opening_balance_minor,balance_minor) VALUES(?, 'A','EUR','wallet',5000,3500),(?,'B','USD','wallet',0,1200)", a, b);
  await db.runAsync("INSERT INTO categories(sync_id,name,type,icon_key) VALUES(?,'C','EXPENSE','category')", c);
  await db.runAsync("INSERT INTO entries(sync_id,title,type,amount_minor,date_time,account_sync_id,category_sync_id) VALUES(?,'=2+2','EXPENSE',500,'2025-01-02T10:00:00',?,?)", crypto.randomUUID(), a, c);
  await db.runAsync("INSERT INTO transfers(sync_id,from_account_sync_id,to_account_sync_id,amount_minor,target_amount_minor,source_currency_code,target_currency_code,date_time) VALUES(?,?,?,1000,1200,'EUR','USD','2025-01-03T10:00:00.000Z')", crypto.randomUUID(), a, b);
  db.groups = { groups: ['A/B', 'A:B'].map(name => ({ source: { group: { name, mode: 'ACTIVE', ownerId: 99 } }, options: { private: true } })) };
  return exportBudget(db, '1', 'ru', null);
}

test('round trip on current SQLite migrations, queue, links and repeated cross-profile import', async t => {
  const data = await fixture(t);
  const raw = JSON.stringify(data);
  assert.doesNotMatch(raw, /ownerId|private|server_version|command_id/);
  const db = await database(t);
  const p = await previewBudget(db, '2', raw);
  assert.notEqual(p.plan.mapped.accounts[0].sync_id, data.accounts[0].sync_id);
  await restoreBudget(db, p, [], true, () => true);
  const balances = async () => (await db.getAllAsync('SELECT balance_minor FROM accounts ORDER BY name')).map(r => r.balance_minor);
  assert.deepEqual(await balances(), [3500, 1200]);
  const pending = await db.getAllAsync('SELECT command_id commandId, entity_sync_id entitySyncId, entity_type entityType, operation, payload_json payloadJson, created_at createdAt FROM sync_outbox');
  for (const command of pending) buildSyncCommandRequest(command, { entryAccountCurrencyCode: 'EUR', transferTimeZone: 'UTC' });
  assert.ok(pending.length >= 5);
  const again = await previewBudget(db, '2', raw);
  assert.equal(again.plan.additions.length + again.plan.conflicts.length, 0);
  data.entries[0].amount_minor = 700;
  data.balances[data.entries[0].account_sync_id] -= 200;
  const edited = await previewBudget(db, '2', JSON.stringify(data));
  assert.equal(edited.plan.conflicts.length, 1);
  await restoreBudget(db, edited, ['current'], false, () => true);
  assert.deepEqual(await balances(), [3500, 1200]);
  await restoreBudget(db, edited, ['file'], false, () => true);
  assert.deepEqual(await balances(), [3300, 1200]);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM sync_outbox')).n, pending.length);
  await assert.rejects(restoreBudget(db, edited, ['file'], false, () => true), StaleBackup);
});

test('reject broken links and rollback rows and outbox together', async t => {
  const data = await fixture(t);
  const db = await database(t);
  const p = await previewBudget(db, '1', JSON.stringify(data));
  assert.equal(p.plan.mapped.accounts[0].sync_id, data.accounts[0].sync_id);
  await db.execAsync("CREATE TRIGGER stop BEFORE INSERT ON transfers BEGIN SELECT RAISE(ABORT, 'stop'); END");
  const before = await db.getFirstAsync('SELECT count(*) n FROM sync_outbox');
  await assert.rejects(restoreBudget(db, p, [], false, () => true), /stop/);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM accounts')).n, 0);
  assert.deepEqual(await db.getFirstAsync('SELECT count(*) n FROM sync_outbox'), before);
  data.entries[0].category_sync_id = crypto.randomUUID();
  await assert.rejects(previewBudget(db, '1', JSON.stringify(data)));
});

test('workbook keeps untrusted titles literal and allocates distinct valid group sheets', async t => {
  const { workbook } = await import('../src/services/budget-workbook.ts');
  const { default: JSZip } = await import('jszip');
  const data = await fixture(t);
  data.groups[0].entries.push({ title: 'Coffee', type: 'EXPENSE', amount: 5, author: 'Alex' });
  const bytes = await workbook(data, 'ru');
  const zip = await JSZip.loadAsync(bytes);
  const index = await zip.file('xl/workbook.xml').async('string');
  assert.match(index, /name="Группа &quot;A B&quot;"/);
  assert.match(index, /name="Группа &quot;A B&quot; 2"/);
  const entries = await zip.file('xl/worksheets/sheet3.xml').async('string');
  assert.match(index, /Операции на личных счетах/);
  const transfers = await zip.file('xl/worksheets/sheet4.xml').async('string');
  assert.match(transfers, /Курс/);
  assert.match(transfers, /<v>1.2<\/v>/);
  const group = await zip.file('xl/worksheets/sheet6.xml').async('string');
  assert.match(group, /Автор/);
  assert.match(group, /Alex/);
  assert.match(group, /<row><c s="1"\/>/);
  const styles = await zip.file('xl/styles.xml').async('string');
  assert.match(styles, /<b\/>/);
  assert.match(styles, /style="thin"/);
  assert.match(entries, />=2\+2</);
  assert.doesNotMatch(entries, /<f>/);
});

test('same-name records keep different identities, archives follow their operations, invalid backups fail closed', async t => {
  const data = await fixture(t);
  const db = await database(t);
  data.accounts[1].name = data.accounts[0].name;
  data.accounts[0].archived_at = '2025-01-05T00:00:00.000Z';
  const p = await previewBudget(db, '1', JSON.stringify(data));
  await restoreBudget(db, p, [], false, () => true);
  assert.equal((await db.getFirstAsync('SELECT COUNT(*) n FROM accounts')).n, 2);
  assert.equal((await db.getFirstAsync('SELECT operation FROM sync_outbox ORDER BY rowid DESC LIMIT 1')).operation, 'ARCHIVE');
  assert.equal((await previewBudget(db, '1', JSON.stringify(data))).plan.conflicts.length, 0);
  for (const change of [{ version: 3 }, { accounts: [...data.accounts, data.accounts[0]] },
    { entries: [{ ...data.entries[0], amount_minor: -1 }] }, { transfers: [{ ...data.transfers[0], source_currency_code: 'USD' }] }]) {
    await assert.rejects(previewBudget(db, '1', JSON.stringify({ ...data, ...change })));
  }
});

test('cancelled preview cannot write, matched standard categories retain the local identifier', async t => {
  const data = await fixture(t);
  const db = await database(t);
  const source = data.categories.find(r => r.default_key === 'groceries');
  const id = crypto.randomUUID();
  await db.runAsync("DELETE FROM categories WHERE default_key='groceries'");
  await db.runAsync("INSERT INTO categories(sync_id,name,type,icon_key,default_key) VALUES(?,'Groceries','EXPENSE','groceries','groceries')", id);
  if (!source) {
    data.categories.push({ sync_id: crypto.randomUUID(), name: 'Groceries', type: 'EXPENSE', icon_key: 'groceries',
      icon_color: null, default_key: 'groceries', name_overrides_json: '{}' });
  }
  data.entries[0].category_sync_id = data.categories.find(r => r.default_key === 'groceries').sync_id;
  const p = await previewBudget(db, '2', JSON.stringify(data));
  assert.equal(p.plan.mapped.entries[0].category_sync_id, id);
  const choices = p.plan.conflicts.map(() => 'current');
  await assert.rejects(restoreBudget(db, p, choices, false, () => false), StaleBackup);
  assert.equal((await db.getFirstAsync('SELECT COUNT(*) n FROM entries')).n, 0);
});

test('JSON backup over 24 MiB can be previewed and restored', async t => {
  const data = await fixture(t);
  const entry = data.entries[0];
  data.balances[entry.account_sync_id] -= 2699 * entry.amount_minor;
  data.entries = Array.from({ length: 2700 }, () => ({
    ...entry, sync_id: crypto.randomUUID(), description: 'x'.repeat(9500),
  }));
  const db = await database(t);
  const raw = JSON.stringify(data);
  assert.ok(Buffer.byteLength(raw) > 24 * 1024 * 1024);
  const preview = await previewBudget(db, '1', raw);
  await restoreBudget(db, preview, [], false, () => true);
  const exported = await exportBudget(db, '1', 'ru', null);
  assert.equal(exported.entries.length, data.entries.length);
  assert.ok(Buffer.byteLength(JSON.stringify(exported)) > 24 * 1024 * 1024);
});

test('personal legs affect restored balances once without replaying group operations', async t => {
  const data = await fixture(t);
  const a = data.accounts.find(row => row.name === 'A');
  data.version = 1;
  data.transfers = [];
  data.balances[data.accounts.find(r => r.name === 'B').sync_id] = 0;
  a.opening_balance_minor = 100000;
  data.entries[0].amount_minor = 10000;
  data.external = [-25000, 5000].map(delta_minor => ({ account_sync_id: a.sync_id, delta_minor,
    date_time: '2025-01-04T10:00:00.000Z', description: null }));
  data.balances[a.sync_id] = 70000;
  const raw = JSON.stringify(data);
  const db = await database(t);
  const preview = await previewBudget(db, '2', raw);
  await restoreBudget(db, preview, [], false, () => true);
  const restored = await db.getFirstAsync("SELECT balance_minor, sync_id FROM accounts WHERE name='A'");
  assert.equal(restored.balance_minor, 70000);
  const cmd = await db.getFirstAsync('SELECT payload_json FROM sync_outbox WHERE entity_sync_id=?', restored.sync_id);
  assert.equal(JSON.parse(cmd.payload_json).openingBalanceMinor, 100000);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM external_transfers')).n, 2);
  const again = await previewBudget(db, '2', raw);
  assert.equal(again.plan.additions.length + again.plan.conflicts.length, 0);
  await restoreBudget(db, again, [], false, () => true);
  assert.equal((await db.getFirstAsync("SELECT balance_minor FROM accounts WHERE name='A'")).balance_minor, 70000);
  data.external[0].account_sync_id = crypto.randomUUID();
  await assert.rejects(previewBudget(db, '2', JSON.stringify(data)));
});

test('export group authors from cached usernames and membership without exposing member records', async t => {
  const db = await database(t);
  db.groups = { groups: [{ source: { group: { name: 'Team' } }, snapshot: {
    members: [{ userId: 7, username: 'Alex', email: 'private' }],
    accounts: [], categories: [], shares: [], entries: [{ createdByUserId: 7 }, { createdByUsername: 'Sam' }],
    transfers: [{ createdByUserId: 7 }], crossBudgetTransfers: [{ createdByUserId: 7, legs: [] }],
  } }] };
  const { groups } = await exportBudget(db, '1', 'ru', null);
  assert.deepEqual(groups[0].entries.map(r => r.author), ['Alex', 'Sam']);
  assert.equal(groups[0].transfers[0].author, 'Alex');
  assert.equal(groups[0].cross[0].author, 'Alex');
  assert.doesNotMatch(JSON.stringify(groups), /private|userId/);
});

test('ten years, 100 accounts, 500 categories and 20 groups of 20 members', { skip: process.env.BUDGET_LOAD !== '1' }, async t => {
  const { workbook } = await import('../src/services/budget-workbook.ts');
  const { default: JSZip } = await import('jszip');
  const src = await database(t);
  const target = await database(t);
  const seq = size => 'WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<' + size + ') ';
  await src.execAsync(`
    ${seq(100)} INSERT INTO accounts(sync_id,name,currency_code,icon_key,opening_balance_minor,balance_minor)
      SELECT printf('00000000-0000-4000-8000-%012d', n),'Account '||n,'EUR','wallet',500000,500000 FROM seq;
    ${seq(500)} INSERT INTO categories(sync_id,name,type,icon_key)
      SELECT printf('00000000-0000-4100-8000-%012d',n),'Category '||n,'EXPENSE','category' FROM seq;
    ${seq(100000)} INSERT INTO entries(sync_id,title,type,amount_minor,date_time,account_sync_id,category_sync_id)
      SELECT printf('00000000-0000-4200-8000-%012d',n),'Purchase '||n,'EXPENSE',100,
        strftime('%Y-%m-%dT12:00:00','2012-01-01','+'||((n-1)%3653)||' days'),
        printf('00000000-0000-4000-8000-%012d',1+n%100),printf('00000000-0000-4100-8000-%012d',1+n%500) FROM seq;
    ${seq(10000)} INSERT INTO transfers(sync_id,from_account_sync_id,to_account_sync_id,amount_minor,target_amount_minor,
      source_currency_code,target_currency_code,date_time)
      SELECT printf('00000000-0000-4300-8000-%012d',n),printf('00000000-0000-4000-8000-%012d',1+n%100),
        printf('00000000-0000-4000-8000-%012d',1+(n+1)%100),20,20,'EUR','EUR',
        strftime('%Y-%m-%dT12:00:00.000Z','2012-01-01','+'||((n-1)%3653)||' days') FROM seq;
    UPDATE accounts SET balance_minor=500000-100*(SELECT count(*) FROM entries WHERE account_sync_id=accounts.sync_id)
      +20*(SELECT count(*) FROM transfers WHERE to_account_sync_id=accounts.sync_id)
      -20*(SELECT count(*) FROM transfers WHERE from_account_sync_id=accounts.sync_id);
  `);
  src.groups = { groups: Array.from({ length: 20 }, (_, i) => ({
    source: { group: { name: 'Group ' + i, mode: 'ACTIVE' } },
    snapshot: { members: Array.from({ length: 20 }, (_, j) => ({ userId: j+1, username: 'Member '+j })),
      accounts: [{ id: 1, name: 'A', currencyCode: 'EUR', balance: 0 }], categories: [], shares: [],
      entries: [{ createdByUserId: 20, title: 'Sample', type: 'EXPENSE', amount: 1, accountId: 1, dateTime: '2021-01-01T10:00:00' }] },
  })) };
  let start = performance.now();
  function record(stage, bytes) {
    t.diagnostic(JSON.stringify({ stage, bytes, ms: Math.round(performance.now() - start), peakKiB: process.resourceUsage().maxRSS }));
    start = performance.now();
  }
  const { overviewEntries, prepareRecentTotals } = await import('../src/repositories/analytics-totals.ts');
  const { getEntries } = await import('../src/repositories/entry-repository.ts');
  const bounds = { to: new Date(2022, 0, 1) };
  const measure = async (label, read) => {
    const rows = await read();
    t.diagnostic(JSON.stringify({ stage: label, rows: rows.length, ms: Math.round(performance.now() - start) }));
    start = performance.now();
    assert.equal(rows.reduce((sum, row) => sum + row.amountMinor, 0), 10000000);
    return rows.length;
  };
  await measure('raw rows', () => getEntries(src, { type: 'EXPENSE', ...bounds }));
  const { nextHomePage, createOverviewReader } = await import('../src/repositories/home-feed.ts');
  const dbPage = { key: 'personal', query: { type: 'EXPENSE', ...bounds }, rows: [], more: true, revision: 0 };
  const page = await nextHomePage(src, dbPage);
  assert.equal(page.rows.length, 100);
  const next = await nextHomePage(src, page);
  assert.equal(new Set(next.rows.map(row => row.syncId)).size, 200);
  const month = { from: new Date(2021, 11, 1), to: bounds.to };
  const expected = await getEntries(src, { type: 'EXPENSE', ...month });
  const monthly = await overviewEntries(src, ['EXPENSE'], month, 'EUR');
  assert.equal(monthly.reduce((n, row) => n + row.amountMinor, 0), expected.length * 100);
  const remaining = async () => (await src.getFirstAsync('SELECT count(*) n FROM analytics_dirty')).n;
  const before = await remaining();
  assert.ok(before > 100);
  await prepareRecentTotals(src, 'EUR', () => false);
  assert.equal(await remaining(), before);
  await prepareRecentTotals(src, 'EUR', () => true);
  assert.ok(await remaining() < before);
  record('first month and background preparation');
  for (const stage of ['build', 'reuse']) {
    assert.ok(await measure(stage, () => overviewEntries(src, ['EXPENSE'], bounds, 'EUR')) < 100000);
  }
  const read = createOverviewReader();
  const cached = await read(src, ['EXPENSE'], bounds, 'EUR', 0);
  assert.equal(await read(src, ['EXPENSE'], bounds, 'EUR', 0), cached);
  assert.notEqual(await read(src, ['EXPENSE'], bounds, 'EUR', 1), cached);
  const file = await exportBudget(src, '1', 'ru', null);
  const raw = JSON.stringify(file);
  record('json', Buffer.byteLength(raw));
  assert.deepEqual([file.accounts.length, file.categories.length, file.entries.length, file.transfers.length, file.groups.length],
    [100, 500, 100000, 10000, 20]);
  const p = await previewBudget(target, '2', raw);
  record('preview');
  await restoreBudget(target, p, [], true, () => true);
  record('restore');
  const balances = db => db.getAllAsync('SELECT name,balance_minor FROM accounts ORDER BY name');
  assert.deepEqual(await balances(target), await balances(src));
  assert.equal((await target.getFirstAsync('SELECT count(*) n FROM sync_outbox')).n, 110600);
  assert.ok(file.groups.every(group => group.entries[0].author === 'Member 19'));
  const totals = await target.getAllAsync("SELECT substr(date_time,1,7) month, SUM(amount_minor) total FROM entries GROUP BY month");
  assert.equal(totals.length, 120);
  assert.equal(totals.reduce((sum, row) => sum + row.total, 0), 10000000);
  assert.equal((await target.getFirstAsync('SELECT sum(balance_minor) total FROM accounts')).total, 40000000);
  record('monthly aggregation and balance check');
  const again = await previewBudget(target, '2', raw);
  record('repeat');
  assert.equal(again.plan.skipped, 110600);
  const { claimNextSyncCommand, acknowledgeSyncCommand } = await import('../src/repositories/sync-outbox-repository.ts');
  for (let i = 0; i < 1000; i++) {
    const cmd = await claimNextSyncCommand(target, 'UTC');
    assert.ok(cmd);
    await acknowledgeSyncCommand(target, cmd.commandId, { entity: { id: i + 1, version: 0 }, accountVersionChanges: [] });
  }
  record('1000 local claims and acknowledgements');
  const bytes = await workbook(file, 'ru');
  record('xlsx', bytes.length);
  const zip = await JSZip.loadAsync(bytes);
  assert.equal(zip.file(/^xl\/worksheets\/sheet\d+\.xml$/).length, 25);
  for (const [sheet, size] of [[3, 100000], [4, 10000]]) {
    const xml = await zip.file('xl/worksheets/sheet' + sheet + '.xml').async('string');
    assert.equal(xml.split('<row>').length, size + 2);
  }
  record('read workbook');
});

test('offline restore preserves UUIDs and retries the same request until acknowledged', async t => {
  const { claimNextSyncCommand, acknowledgeSyncCommand } = await import('../src/repositories/sync-outbox-repository.ts');
  const file = await fixture(t);
  const db = await database(t);
  const raw = JSON.stringify(file);
  const preview = await previewBudget(db, '1', raw);
  await restoreBudget(db, preview, [], false, () => true);
  const ids = new Set(['accounts', 'categories', 'entries', 'transfers'].flatMap(k => file[k].map(r => r.sync_id)));
  const seen = new Set();
  while (ids.size) {
    const cmd = await claimNextSyncCommand(db, 'UTC');
    assert.ok(cmd);
    const retry = await claimNextSyncCommand(db, 'UTC');
    assert.equal(retry.commandId, cmd.commandId);
    assert.deepEqual(retry.request, cmd.request);
    const body = JSON.parse(cmd.request.body);
    assert.equal(cmd.operation, 'CREATE');
    assert.equal(cmd.entitySyncId, body.syncId);
    assert.ok(ids.delete(body.syncId));
    if (cmd.entityType === 'ENTRY') {
      assert.ok(seen.has(body.accountSyncId) && seen.has(body.categorySyncId));
      assert.equal(body.amount, 5);
    }
    if (cmd.entityType === 'TRANSFER') {
      assert.ok(seen.has(body.fromAccountSyncId) && seen.has(body.toAccountSyncId));
      assert.deepEqual([body.amount, body.targetAmount], [10, 12]);
    }
    seen.add(body.syncId);
    await acknowledgeSyncCommand(db, cmd.commandId, {
      entity: { id: seen.size, version: 0 }, accountVersionChanges: [],
    });
  }
  assert.equal(await claimNextSyncCommand(db, 'UTC'), null);
  const again = await previewBudget(db, '1', raw);
  assert.equal(again.plan.skipped, seen.size);
});

test('bulk decisions across four types update each balance once, including a moved entry', async t => {
  const { importDecisions } = await import('../src/services/import-decisions.ts');
  const data = await fixture(t);
  const db = await database(t);
  const preview = () => previewBudget(db, '2', JSON.stringify(data));
  await restoreBudget(db, await preview(), [], false, () => true);
  const a = data.accounts.find(r => r.name === 'A');
  const b = data.accounts.find(r => r.name === 'B');
  a.name = 'Edited';
  data.categories.find(r => r.name === 'C').name = 'Food';
  data.entries[0].account_sync_id = b.sync_id;
  data.transfers[0].target_amount_minor = 1500;
  data.balances[a.sync_id] = 4000;
  data.balances[b.sync_id] = 1000;
  const p = await preview();
  const kinds = { accounts: 'account', categories: 'category', entries: 'entry', transfers: 'transfer' };
  const items = p.plan.conflicts.map(c => ({ kind: kinds[c.table], syncId: c.incoming.sync_id }));
  assert.deepEqual(items.map(i => i.kind), ['account', 'category', 'entry', 'transfer']);
  await restoreBudget(db, p, importDecisions(items, [], 'current', true), false, () => true);
  assert.equal((await preview()).plan.conflicts.length, 4);
  await restoreBudget(db, p, importDecisions(items, [], 'file', true), false, () => true);
  const after = await exportBudget(db, '2', 'ru', null);
  assert.deepEqual(['Edited', 'B'].map(name => after.balances[after.accounts.find(r => r.name === name).sync_id]), [4000, 1000]);
  assert.equal((await preview()).plan.conflicts.length, 0);
});

test('reject truncated JSON and incorrect references, roll back even at final cancellation', async t => {
  const data = await fixture(t);
  const db = await database(t);
  const raw = JSON.stringify(data);
  const before = await db.getFirstAsync('SELECT * FROM app_preferences WHERE id=1');
  data.settings.currency = before.primary_currency_code === 'USD' ? 'EUR' : 'USD';
  for (const bad of [raw.slice(0, -7), JSON.stringify({ ...data, categories: [] }), '{"version":1}']) {
    await assert.rejects(previewBudget(db, '2', bad));
  }
  const p = await previewBudget(db, '2', JSON.stringify(data));
  let visits = 0;
  await assert.rejects(restoreBudget(db, p, [], true, () => ++visits === 1), StaleBackup);
  assert.equal(visits, 2);
  assert.deepEqual(await db.getFirstAsync('SELECT * FROM app_preferences WHERE id=1'), before);
  for (const table of ['accounts', 'entries', 'transfers', 'sync_outbox']) {
    assert.equal((await db.getFirstAsync('SELECT count(*) n FROM ' + table)).n, 0);
  }
  await restoreBudget(db, p, [], true, () => true);
  assert.equal((await exportBudget(db, '2', 'ru', null)).settings.currency, data.settings.currency);
});

test('audit: missing transaction must not silently change a restored balance', async t => {
  const data = await fixture(t);
  data.entries = [];
  const db = await database(t);
  const id = data.accounts.find(a => a.name === 'A').sync_id;
  let p;
  try {
    p = await previewBudget(db, '1', JSON.stringify(data));
  } catch (error) {
    assert.match(error.message, /Invalid budget backup/);
    return;
  }
  await restoreBudget(db, p, [], false, () => true);
  const restored = await db.getFirstAsync('SELECT balance_minor FROM accounts WHERE sync_id=?', id);
  assert.equal(restored.balance_minor, data.balances[id]);
});

test('audit: account icon keys must fit the server limit', async t => {
  const data = await fixture(t);
  data.accounts[0].icon_key = 'x'.repeat(65);
  const db = await database(t);
  await assert.rejects(previewBudget(db, '1', JSON.stringify(data)), /Invalid budget backup/);
});

test('audit: a later cross-profile backup with new group movements can be previewed', async t => {
  const data = await fixture(t);
  const db = await database(t);
  const preview = () => previewBudget(db, '2', JSON.stringify(data));
  await restoreBudget(db, await preview(), [], false, () => true);
  const id = data.accounts.find(r => r.name === 'A').sync_id;
  data.external.push({ sync_id: crypto.randomUUID(), account_sync_id: id, date_time: '2025-02-01T10:00:00.000Z', description: null, delta_minor: -100 });
  data.balances[id] -= 100;
  await restoreBudget(db, await preview(), [], false, () => true);
  const updated = await exportBudget(db, '2', 'ru', null);
  const local = updated.accounts.find(a => a.name === 'A');
  assert.equal(local.opening_balance_minor, 5000);
  assert.equal(updated.balances[local.sync_id], 3400);
  assert.equal(updated.external.length, 1);
  assert.equal((await preview()).incoming.length, 0);
  assert.equal((await previewBudget(db, '2', JSON.stringify(updated))).incoming.length, 0);
  const { claimNextSyncCommand, acknowledgeSyncCommand } = await import('../src/repositories/sync-outbox-repository.ts');
  let history = 0;
  for (let i = 0; i < 10; i++) {
    const cmd = await claimNextSyncCommand(db, 'UTC');
    if (!cmd) break;
    assert.ok(cmd.request.path.startsWith('/api/sync/backup/'));
    if (cmd.request.path.includes('/history/')) {
      history++;
      const body = JSON.parse(cmd.request.body);
      assert.equal(body.deltaMinor, -100);
      assert.equal(body.accountSyncId, local.sync_id);
    }
    await acknowledgeSyncCommand(db, cmd.commandId, { entity: { id: i + 1, version: 0 }, accountVersionChanges: [] });
  }
  assert.equal(history, 1);
});

test('monthly and daily totals match raw amounts, rates, date boundaries and rollback', async t => {
  const { overviewEntries, prepareRecentTotals } = await import('../src/repositories/analytics-totals.ts');
  const { getEntries } = await import('../src/repositories/entry-repository.ts');
  const { calculateEntryTotals } = await import('../src/services/entry-summary-service.ts');
  const db = await database(t);
  await db.execAsync(`
    INSERT INTO accounts(sync_id,name,currency_code,icon_key,opening_balance_minor,balance_minor)
      VALUES('a','Personal','EUR','wallet',0,0),('b','Travel','USD','wallet',0,0);
    INSERT INTO categories(sync_id,name,type,icon_key) VALUES('c','Meals','EXPENSE','category');
    INSERT INTO entries(sync_id,title,type,amount_minor,date_time,account_sync_id,category_sync_id) VALUES
      ('1','A','EXPENSE',101,'2024-01-30T12:00:00','a','c'),
      ('2','B','EXPENSE',102,'2024-02-01T10:00:00','a','c'),
      ('3','C','EXPENSE',103,'2024-02-29T10:00:00','a','c'),
      ('4','D','EXPENSE',1,'2024-02-01T10:00:00','b','c'),
      ('5','E','EXPENSE',1,'2024-02-01T10:01:00','b','c'),
      ('6','F','EXPENSE',21,'2024-02-29T10:00:00','b','c'),
      ('7','G','EXPENSE',30,'2024-03-15T10:00:00','a','c');
  `);
  const accounts = [{ syncId:'a', currencyCode:'EUR' }, { syncId:'b', currencyCode:'USD' }];
  const rates = [{ requestedDate:'2024-02-01', currencyCode:'USD', rate:2 },
    { requestedDate:'2024-02-29', currencyCode:'USD', rate:1.75 }];
  const bounds = { from:new Date(2024,0,20), to:new Date(2024,2,15) };
  async function check(currency = 'EUR') {
    const raw = await getEntries(db, { type:'EXPENSE', ...bounds });
    const cached = await overviewEntries(db, ['EXPENSE'], bounds, currency);
    for (const history of [rates, []]) {
      const totals = rows => calculateEntryTotals(rows, accounts, currency, history, null);
      assert.deepEqual(totals(cached), totals(raw));
    }
    return cached.length;
  }
  assert.equal(await check(), 4);
  assert.deepEqual((await db.getAllAsync('SELECT month FROM analytics_dirty ORDER BY month')).map(r => r.month),
    ['2024-01', '2024-03']);
  await prepareRecentTotals(db, 'EUR', () => true);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM analytics_dirty')).n, 0);
  assert.equal(await check('USD'), 4);
  await check();
  await prepareRecentTotals(db, 'EUR', () => true);
  await db.execAsync("BEGIN; DELETE FROM entries; ROLLBACK;");
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM analytics_dirty')).n, 0);
  await db.execAsync("UPDATE entries SET date_time='2024-03-01T12:00:00',amount_minor=310 WHERE sync_id='2'");
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM analytics_dirty')).n, 2);
  await check();
  await db.execAsync("DELETE FROM entries WHERE sync_id='3'");
  await check();
  await db.execAsync('DELETE FROM analytics_totals');
  await check();
  await db.execAsync('DELETE FROM analytics_meta; DELETE FROM analytics_totals');
  await check();
  assert.ok((await db.getFirstAsync('SELECT count(*) n FROM analytics_totals')).n > 0);
});

test('category pages keep UUID order across timestamp ties, exclude other accounts and share concurrent reads', async t => {
  const { summaryEntries } = await import('../src/repositories/summary-read.ts');
  const db = await database(t);
  await db.execAsync(`
    INSERT INTO accounts(sync_id,name,currency_code,icon_key,opening_balance_minor,balance_minor)
      VALUES('a','Personal','EUR','wallet',0,0),('b','Other','EUR','wallet',0,0);
    INSERT INTO categories(sync_id,name,type,icon_key) VALUES('c','Meals','EXPENSE','category');
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<203)
    INSERT INTO entries(sync_id,title,type,amount_minor,date_time,account_sync_id,category_sync_id)
    SELECT printf('%03d',n),'Meal','EXPENSE',101,'2024-01-30T12:00:00',CASE WHEN n=2 THEN 'b' ELSE 'a' END,'c' FROM seq;
  `);
  const query = { type:'EXPENSE', accountSyncIds:['a'], categorySyncIds:['c'] };
  const page = after => summaryEntries(db, { ...query, page: { size:100, after } }, 1);
  const first = page();
  assert.equal(first, page());
  const a = await first, b = await page(a.at(-1)), c = await page(b.at(-1));
  assert.deepEqual([a.length,b.length,c.length], [100,100,2]);
  assert.deepEqual([...a,...b,...c], await summaryEntries(db, query, 1));
  assert.ok(!a.some(entry => entry.accountSyncId === 'b'));
});

test('33 to 35 adds queue indexes without mutating an existing profile', async t => {
  const db = await database(t);
  await restoreBudget(db, await previewBudget(db, '1', JSON.stringify(await fixture(t))), [], false, () => true);
  const query = 'SELECT * FROM sync_outbox ORDER BY rowid';
  const before = await db.getAllAsync(query);
  await db.execAsync('DROP INDEX idx_outbox_claim; DROP INDEX idx_outbox_dependency; PRAGMA user_version=33');
  await initializeDatabase(db);
  assert.deepEqual(await db.getAllAsync(query), before);
  assert.equal((await db.getFirstAsync("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'idx_outbox_%'")).n, 2);
});

test('same-day duplicate amounts survive legacy import and v2 re-import once per occurrence', async t => {
  const data = await fixture(t);
  const id = data.accounts.find(a => a.name === 'A').sync_id;
  const line = { account_sync_id: id, date_time: '2025-02-01T10:00:00.000Z', description: null, delta_minor: -100 };
  data.version = 1;
  data.external = [line, line];
  data.balances[id] -= 200;
  const db = await database(t);
  const preview = () => previewBudget(db, '2', JSON.stringify(data));
  await restoreBudget(db, await preview(), [], false, () => true);
  assert.equal((await preview()).incoming.length, 0);
  data.version = 2;
  data.external = data.external.map(x => ({ ...x, sync_id: crypto.randomUUID() }));
  assert.equal((await preview()).incoming.length, 0);
  data.external.push({ ...line, sync_id: crypto.randomUUID() });
  data.balances[id] -= 100;
  const more = await preview();
  assert.equal(more.incoming.length, 1);
  await restoreBudget(db, more, [], false, () => true);
  assert.equal((await preview()).incoming.length, 0);
  data.external[1].sync_id = data.external[0].sync_id;
  await assert.rejects(preview());
});

test('duplicate UUIDs and unsupported versions never modify a populated profile', async t => {
  const db = await database(t);
  const file = await fixture(t);
  await restoreBudget(db, await previewBudget(db, '1', JSON.stringify(file)), [], false, () => true);
  const before = await db.getAllAsync('SELECT * FROM sync_outbox ORDER BY rowid');
  for (const name of ['accounts', 'categories', 'entries', 'transfers']) {
    const bad = structuredClone(file);
    bad[name].push(bad[name][0]);
    await assert.rejects(previewBudget(db, '1', JSON.stringify(bad)));
  }
  await assert.rejects(previewBudget(db, '1', JSON.stringify({ ...file, version: 999 })));
  assert.deepEqual(await db.getAllAsync('SELECT * FROM sync_outbox ORDER BY rowid'), before);
});

test('out of space during import rolls back the queue, records and profile mapping, then permits retry', async t => {
  const db = await database(t);
  const raw = JSON.stringify(await fixture(t));
  const preview = await previewBudget(db, '2', raw);
  const run = db.runAsync;
  let writes = 0;
  db.runAsync = async (...args) => {
    if (++writes === 5) throw Error('SQLITE_FULL');
    return run(...args);
  };
  await assert.rejects(restoreBudget(db, preview, [], false, () => true), /SQLITE_FULL/);
  db.runAsync = run;
  for (const table of ['accounts','categories','entries','transfers','sync_outbox'])
    assert.equal((await db.getFirstAsync('SELECT count(*) n FROM ' + table)).n, 0);
  await restoreBudget(db, await previewBudget(db, '2', raw), [], false, () => true);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM entries')).n, 1);
});

test('migration interruption rolls back DDL and user version, retry preserves outbox', async t => {
  const db = await database(t);
  await restoreBudget(db, await previewBudget(db, '1', JSON.stringify(await fixture(t))), [], false, () => true);
  const before = await db.getAllAsync('SELECT * FROM sync_outbox ORDER BY rowid');
  await db.execAsync('DROP INDEX idx_outbox_claim; DROP INDEX idx_outbox_dependency; PRAGMA user_version=33');
  const exec = db.execAsync;
  db.execAsync = async sql => {
    await exec(sql);
    if (sql.includes('idx_outbox_claim')) throw Error('migration interrupted');
  };
  await assert.rejects(initializeDatabase(db), /migration interrupted/);
  assert.equal((await db.getFirstAsync('PRAGMA user_version')).user_version, 33);
  assert.equal((await db.getFirstAsync("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'idx_outbox_%'")).n, 0);
  db.execAsync = exec;
  await initializeDatabase(db);
  assert.equal((await db.getFirstAsync('PRAGMA user_version')).user_version, 35);
  assert.deepEqual(await db.getAllAsync('SELECT * FROM sync_outbox ORDER BY rowid'), before);
});

test('private group credentials and email never enter JSON or workbook parts', async t => {
  const db = await database(t);
  const secrets = { email: 'sentinel@example.org', password: 'sentinel-password', refreshToken: 'sentinel-token' };
  db.groups = { groups: [{ source: { group: { name: 'Team', mode: 'ACTIVE', ...secrets } },
    snapshot: { members: [{ userId: 7, username: 'Alex', ...secrets }], accounts: [], categories: [], shares: [],
      entries: [{ title: 'Lunch', type: 'EXPENSE', amount: 1, dateTime: '2024-02-29T10:00:00', createdByUserId: 7, ...secrets }] } }] };
  const data = await exportBudget(db, '1', 'en', null);
  assert.equal(data.groups[0].entries[0].author, 'Alex');
  assert.doesNotMatch(JSON.stringify(data), /sentinel/);
  const { workbook } = await import('../src/services/budget-workbook.ts');
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await workbook(data, 'en'));
  for (const part of Object.values(zip.files)) if (!part.dir) assert.doesNotMatch(await part.async('string'), /sentinel/);
});

test('bulk import through the outbox and a paged full sync to another database', async t => {
  const { claimNextSyncCommand, acknowledgeSyncCommand } = await import('../src/repositories/sync-outbox-repository.ts');
  const { initializeProfileBudget } = await import('../src/services/initialize-profile-budget.ts');
  const first = await database(t);
  const second = await database(t);
  const data = await fixture(t);
  data.transfers = [];
  data.accounts = data.accounts.filter(a => a.name === 'A');
  data.entries = Array.from({ length: 2000 }, (_, i) => ({
    ...data.entries[0], sync_id: crypto.randomUUID(), title: 'Row ' + i, amount_minor: 1,
  }));
  data.balances = { [data.accounts[0].sync_id]: 3000 };
  const raw = JSON.stringify(data);
  await restoreBudget(first, await previewBudget(first, '1', raw), [], false, () => true);
  const rows = [];
  let balance = 0;
  for (let id = 1; id <= 2002; id++) {
    const cmd = await claimNextSyncCommand(first, 'UTC');
    assert.ok(cmd);
    const body = JSON.parse(cmd.request.body);
    const row = { ...body, id, version: 0 };
    if (cmd.entityType === 'ACCOUNT') {
      balance = Math.round(body.amount * 100);
      Object.assign(row, { archivedAt: null, shared: false });
    } else if (cmd.entityType === 'CATEGORY') row.readOnly = false;
    else {
      assert.equal(cmd.entityType, 'ENTRY');
      balance -= Math.round(body.amount * 100);
    }
    rows.push({ position: id, action: 'UPSERT', entityType: cmd.entityType, syncId: body.syncId, data: row });
    await acknowledgeSyncCommand(first, cmd.commandId, { entity: { id, version: 0 }, accountVersionChanges: [] });
  }
  assert.equal(await claimNextSyncCommand(first, 'UTC'), null);
  assert.equal(balance, 3000);
  rows.find(r => r.entityType === 'ACCOUNT').data.amount = balance / 100;
  const downloadId = crypto.randomUUID();
  t.after(() => { delete globalThis.bulkApi; });
  globalThis.bulkApi = async path => {
    if (path.endsWith('/downloads')) return { downloadId, mode: 'FULL', itemCount: rows.length };
    if (path.endsWith('/complete')) return;
    const after = Number(path.split('after=')[1]);
    const items = rows.slice(after, after + 200);
    const next = after + items.length;
    return { downloadId, mode: 'FULL', items, nextAfter: next < rows.length ? next : null,
      nextCursor: next === rows.length ? downloadId : null };
  };
  await initializeProfileBudget(second, {});
  for (const sql of [
    'SELECT sync_id, opening_balance_minor, balance_minor FROM accounts',
    'SELECT sync_id, name, type FROM categories',
    'SELECT sync_id, title, amount_minor, account_sync_id, category_sync_id FROM entries ORDER BY sync_id',
  ]) assert.deepEqual(await second.getAllAsync(sql), await first.getAllAsync(sql));
  assert.deepEqual(await second.getAllAsync('PRAGMA foreign_key_check'), []);
  assert.equal((await previewBudget(first, '1', raw)).plan.skipped, 2002);
});

test('large sheets keep Unicode, escaped text, row order and empty sections across batches', async t => {
  const { workbook } = await import('../src/services/budget-workbook.ts');
  const { default: JSZip } = await import('jszip');
  const data = await fixture(t);
  const original = data.entries[0];
  data.entries = Array.from({ length: 2050 }, (_, i) => ({
    ...original, title: 'Ряд 🐼 <&> ' + i, description: i === 255 ? '中文'.repeat(4000) : null,
  }));
  data.transfers = [];
  const zip = await JSZip.loadAsync(await workbook(data, 'ru'));
  const sheet = await zip.file('xl/worksheets/sheet3.xml').async('string');
  assert.deepEqual([...sheet.matchAll(/Ряд 🐼 &lt;&amp;&gt; (\d+)/g)].map(m => Number(m[1])),
    data.entries.map((_, i) => i));
  assert.ok(sheet.includes('中文'.repeat(4000)));
  const empty = await zip.file('xl/worksheets/sheet4.xml').async('string');
  assert.equal(empty.split('<row>').length, 3);
});

test('batch boundaries preserve UUIDs, order, balances and atomic rollback of data plus commands', async t => {
  const db = await database(t);
  const file = await fixture(t);
  const rows = (source, count) => Array.from({ length: count }, () => ({ ...source, sync_id: crypto.randomUUID() }));
  file.entries = rows(file.entries[0], 181);
  file.transfers = rows(file.transfers[0], 91);
  const a = file.accounts.find(row => row.name === 'A').sync_id;
  const b = file.accounts.find(row => row.name === 'B').sync_id;
  file.balances = { [a]: 5000 - 181 * 500 - 91 * 1000, [b]: 91 * 1200 };
  const raw = JSON.stringify(file);
  const plan = await previewBudget(db, '1', raw);
  const restore = (active = () => true) => restoreBudget(db, plan, [], false, active);
  const empty = async () => {
    for (const table of ['accounts', 'entries', 'transfers', 'sync_outbox']) {
      assert.equal((await db.getFirstAsync('SELECT count(*) n FROM ' + table)).n, 0);
    }
  };
  let checks = 0;
  await assert.rejects(restore(() => ++checks === 1), StaleBackup);
  await empty();
  await db.execAsync(`CREATE TEMP TRIGGER fail_queue BEFORE INSERT ON sync_outbox
    WHEN NEW.entity_type='TRANSFER' AND (SELECT count(*) FROM sync_outbox WHERE entity_type='TRANSFER')=5
    BEGIN SELECT RAISE(ABORT, 'queue interrupted'); END;`);
  await assert.rejects(restore(), /queue interrupted/);
  await empty();
  await db.execAsync('DROP TRIGGER fail_queue');
  const run = db.runAsync;
  let statements = 0;
  db.runAsync = async (sql, ...args) => {
    statements++;
    assert.ok(args.flat().length <= 999);
    return run(sql, ...args);
  };
  await restore();
  assert.ok(statements < 50, 'new activity should be written in batches');
  const commands = await db.getAllAsync('SELECT * FROM sync_outbox ORDER BY rowid');
  const expected = [...file.accounts, ...file.categories, ...file.entries, ...file.transfers];
  assert.deepEqual(commands.map(c => c.entity_sync_id), expected.map(r => r.sync_id));
  assert.equal(new Set(commands.map(c => c.command_id)).size, expected.length);
  for (const command of commands) {
    const payload = JSON.parse(command.payload_json);
    assert.equal(payload.syncId, command.entity_sync_id);
    assert.equal(payload.backupImport, true);
    assert.equal(command.operation, 'CREATE');
  }
  assert.deepEqual((await exportBudget(db, '1', 'ru', null)).balances, file.balances);
  assert.equal((await previewBudget(db, '1', raw)).plan.skipped, expected.length);
});
