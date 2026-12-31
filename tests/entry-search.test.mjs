import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-crypto') return nextResolve('node:crypto', context);
    if (specifier === 'expo/fetch') return nextResolve('data:text/javascript,export function fetch() { throw Error() }', context);
    if (specifier === '@react-native-async-storage/async-storage') {
      return nextResolve('data:text/javascript,export default {getItem: async () => null}', context);
    }
    const source = specifier.startsWith('@/')
      ? new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url)
      : specifier.startsWith('./') && !/\.[cm]?[jt]sx?$/.test(specifier)
        ? new URL(specifier + '.ts', context.parentURL)
        : null;
    return nextResolve(source && existsSync(source) ? source.href : specifier, context);
  },
});

const { getEntries } = await import('../src/repositories/entry-repository.ts');
const { nextEntryOrder, orderEntries, normalizeSearch, resetCaption } = await import('../src/utils/entry-search.ts');
const { calculateEntryTotals } = await import('../src/services/entry-summary-service.ts');

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE entries(sync_id TEXT, server_id, server_version, title, type, amount_minor INTEGER,
    date_time, description, account_sync_id, category_sync_id, created_by_user_id, created_by_username)`);
  db.exec("CREATE TABLE accounts(sync_id, currency_code); INSERT INTO accounts VALUES ('a','EUR')");
  const add = db.prepare("INSERT INTO entries VALUES (?,null,null,?,'EXPENSE',?,?,?,'a','c',null,null)");
  for (let i = 0; i < 215; i++) {
    add.run(String(i), i ? 'Other' : 'Ёлка *?[]', i + 1, '2026-01-' + String(i % 27 + 1).padStart(2, '0'),
      i ? null : 'Prisma 50%_ ВЫГОДА');
  }
  return { getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args) };
}

test('terms match across title and description beyond page one, preserving literal symbols', async t => {
  const db = fixture(t);
  const type = 'EXPENSE';
  const page = await getEntries(db, { type, page: { size: 100 } });
  assert.ok(!page.some(e => e.syncId === '0'));
  for (const search of ['  ВЫГ  елК pri ', '*?[]', '50%_', 'PRISMA']) {
    const rows = await getEntries(db, { type, search: normalizeSearch(search) });
    assert.deepEqual(rows.map(e => e.syncId), ['0']);
  }
  assert.equal((await getEntries(db, { type, search: 'елка', accountSyncIds: ['b'] })).length, 0);
  assert.equal((await getEntries(db, { type, search: 'елка', categorySyncIds: ['other'] })).length, 0);
  assert.equal((await getEntries(db, { type, search: 'елка отсутствует' })).length, 0);
});

test('both chronological cursors cover all rows including ties', async t => {
  const db = fixture(t);
  for (const oldest of [true, false]) {
    const query = { type: 'EXPENSE', oldest };
    const seen = [];
    let batch;
    do {
      batch = await getEntries(db, { ...query, page: { size: 100, after: seen.at(-1) } });
      seen.push(...batch);
    } while (batch.length);
    assert.equal(new Set(seen.map(e => e.syncId)).size, 215);
    assert.deepEqual(seen, await getEntries(db, query));
    assert.equal(seen[0].dateTime, oldest ? '2026-01-01' : '2026-01-27');
  }
});

test('sort by converted amounts, newer first on ties, unavailable rates last', () => {
  const accounts = ['EUR', 'USD', 'JPY'].map(currencyCode => ({ currencyCode, syncId: currencyCode }));
  const rows = [['EUR', 100, '01'], ['USD', 150, '02'], ['EUR', 100, '03'], ['JPY', 1000, '04']]
    .map(([accountSyncId, amountMinor, day]) => ({ accountSyncId, amountMinor, dateTime: '2025-01-' + day, syncId: day, categorySyncId: 'c' }));
  const amounts = new Map();
  calculateEntryTotals(rows, accounts, 'EUR', [{ requestedDate: '2025-01-02', currencyCode: 'USD', rate: 2 }], null, amounts);
  assert.deepEqual(orderEntries(rows, 'largest', amounts).map(e => e.syncId), ['03', '01', '02', '04']);
  assert.deepEqual(orderEntries(rows, 'smallest', amounts).map(e => e.syncId), ['02', '03', '01', '04']);
});

test('SQLite totals and amount pagination cover the same matches', async t => {
  const db = fixture(t);
  const query = { type: 'EXPENSE', search: 'oth' };
  const totals = await getEntries(db, { ...query, chartCurrency: 'EUR' });
  assert.equal(totals.length, 1);
  assert.equal(totals[0].amountMinor, 215 * 216 / 2 - 1);
  for (const amountOrder of ['largest', 'smallest']) {
    const seen = [];
    let batch;
    do {
      batch = await getEntries(db, { ...query, amountOrder, page: { size: 100, after: seen.at(-1) } });
      seen.push(...batch);
    } while (batch.length && seen.length < 300);
    assert.equal(seen.length, 214);
    assert.equal(seen[0].amountMinor, amountOrder === 'largest' ? 215 : 2);
    assert.equal(new Set(seen.map(e => e.syncId)).size, 214);
  }
});

test('repeated taps cycle through all four orders and restore the default', () => {
  let order = 'newest';
  for (const expected of ['oldest', 'largest', 'smallest', 'newest']) {
    order = nextEntryOrder(order);
    assert.equal(order, expected);
  }
});

test('reset caption lists only active filters with a middle dot', () => {
  const title = 'Сбросить фильтры';
  assert.equal(resetCaption(title, [false, undefined]), title);
  assert.equal(resetCaption(title, ['Счета', 'Категории', false]), title + ' (счета · категории)');
  assert.equal(resetCaption(title, [false, 'Поиск', 'сумма по убыванию']), title + ' (поиск · сумма по убыванию)');
  assert.equal(resetCaption(title, [false, 'сначала старые записи']), title + ' (сначала старые записи)');
});
