import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const mocks = {
  'expo-crypto': `import { createHash, randomUUID } from 'node:crypto';
    export { randomUUID };
    export const CryptoDigestAlgorithm = { SHA256: 'sha256' };
    export async function digestStringAsync(algorithm, value) { return createHash(algorithm).update(value).digest('hex'); }`,
  '@/api/api-client': 'export function apiRequest(){ throw new Error("No network during import"); }',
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
  data.transfers = [];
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
  assert.equal(JSON.parse(cmd.payload_json).openingBalanceMinor, 80000);
  assert.equal((await db.getFirstAsync('SELECT count(*) n FROM external_transfers')).n, 0);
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
