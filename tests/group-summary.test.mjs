import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier.startsWith('@/')
      ? new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href
      : specifier, context);
  },
});
const { EMPTY_SUMMARY, mergeSummary } = await import('../src/services/group-summary-data.ts');

const shared = { accountSyncId: 'account', name: 'Shared account', currencyCode: 'EUR', iconKey: 'cash' };
const operation = {
  entityType: 'ENTRY', syncId: 'expense', sourceVersion: 1, deleted: false,
  data: { title: 'Food', type: 'EXPENSE', amount: '2.30', categoryName: 'Groceries',
    dateTime: '2026-12-01T10:00:00', description: null },
};
const snapshot = (operations) => ({
  accounts: [], categories: [], entries: [], shares: [{ account: shared, operations }],
});

test('one shared account and operation appearing in two groups are counted only once', () => {
  const view = mergeSummary(EMPTY_SUMMARY, [snapshot([operation]), snapshot([operation])], { types: ['EXPENSE'] });
  assert.equal(view.accounts.length, 1);
  assert.deepEqual(view.entries.map((entry) => entry.amountMinor), [230]);
});

test('category filters only offer the transaction type of the current tab', () => {
  const income = { ...operation, syncId: 'income', data: { ...operation.data, type: 'INCOME', categoryName: 'Salary' } };
  const group = snapshot([operation, income]);
  const all = mergeSummary(EMPTY_SUMMARY, [group], { types: ['EXPENSE', 'INCOME'] });
  for (const type of ['EXPENSE', 'INCOME']) {
    const other = all.categories.find((category) => category.type !== type);
    const view = mergeSummary(EMPTY_SUMMARY, [group], { types: [type], categoryIds: [other.syncId] });
    assert.deepEqual(view.categories.map((category) => category.type), [type]);
    assert.deepEqual(view.categoryIds, []);
    assert.deepEqual(view.entries.map((entry) => entry.type), [type]);
  }
});

test('personal scope keeps the local version and a group-only scope keeps its disclosed version', () => {
  const group = mergeSummary(EMPTY_SUMMARY, [snapshot([operation])], { types: ['EXPENSE'] });
  const personal = { ...group, entries: [{ ...group.entries[0], amountMinor: 300 }] };
  const combined = mergeSummary(personal, [snapshot([operation])], { types: ['EXPENSE'], accountIds: ['account'] });
  assert.deepEqual(combined.entries.map((entry) => entry.amountMinor), [300]);
  assert.equal(combined.personalIds.has('expense'), true);
  assert.equal(group.personalIds.has('expense'), false);
  assert.deepEqual(group.entries.map((entry) => entry.amountMinor), [230]);
});

test('filters exclude deleted and out-of-period operations and drop unavailable account choices', () => {
  const view = mergeSummary(EMPTY_SUMMARY, [snapshot([
    operation, { ...operation, syncId: 'deleted', deleted: true },
    { ...operation, syncId: 'outside', data: { ...operation.data, dateTime: '2026-11-30T23:59:59' } },
  ])], { types: ['EXPENSE'], from: '2026-12-01T00:00:00', accountIds: ['unavailable'] });
  assert.deepEqual(view.accountIds, []);
  assert.deepEqual(view.entries.map((entry) => entry.syncId), ['expense']);
});

const { accountsForOverview } = await import('../src/services/group-account-balances.ts');
const { mergeGroupTransfers } = await import('../src/services/group-transfer-history.ts');

test('account balances deduplicate personal shares and exclude closed balances', () => {
  const personal = [{ syncId: 'account', balanceMinor: 123, isHidden: 1 }];
  const active = { ...shared, active: true, balanceVisible: true, balance: '10.29' };
  const closed = { ...active, accountSyncId: 'closed', active: false, balance: '99.00' };
  const inaccessible = { ...active, accountSyncId: 'restricted', balanceVisible: false };
  const group = { accounts: [], shares: [active, closed, inaccessible].map((account) => ({ account })) };
  assert.deepEqual(accountsForOverview(personal, [group, group], true), personal);
  assert.deepEqual(accountsForOverview(personal, [group, group], false)
    .map(({ syncId, balanceMinor }) => [syncId, balanceMinor]), [['account', 1029]]);
});

test('a disclosed transfer keeps its visible leg and preserves author without inventing an amount', () => {
  const sharedAccount = { ...shared, ownerId: 7, ownerUsername: 'Test User' };
  const projection = {
    entityType: 'TRANSFER', syncId: 'transfer', deleted: false,
    data: { dateTime: '2026-12-01T12:00:00', description: null, amount: '15.95', direction: 'INCOMING', createdByUserId: 7 },
  };
  const group = { accounts: [], shares: [{ account: sharedAccount, operations: [projection] }] };
  const result = mergeGroupTransfers([], [group, group], { accountIds: ['account'] });
  assert.equal(result.transfers.length, 1);
  assert.equal(result.transfers[0].toAccountSyncId, 'account');
  assert.equal(result.transfers[0].targetAmountMinor, 1595);
  assert.equal(result.transfers[0].disclosedDirection, 'INCOMING');
  assert.equal(result.transfers[0].fromAccountSyncId, '');
  assert.equal(result.transfers[0].authorName, 'Test User');
});

const { parseSummarySelection } = await import('../src/services/summary-selection.ts');

test('analytics drill-down preserves temporary sources including an empty selection', () => {
  assert.deepEqual(parseSummarySelection('{"includesPersonal":false,"groupIds":[7,7,9]}'),
    { includesPersonal: false, groupIds: [7, 9] });
  assert.deepEqual(parseSummarySelection('{"includesPersonal":false,"groupIds":[]}'),
    { includesPersonal: false, groupIds: [] });
  assert.equal(parseSummarySelection('{"includesPersonal":false,"groupIds":[-1]}'), undefined);
  assert.equal(parseSummarySelection(undefined), undefined);
});

test('a disclosed default category uses the catalog icon when the snapshot has no custom icon', () => {
  const view = mergeSummary(EMPTY_SUMMARY, [snapshot([{
    ...operation, data: { ...operation.data, categoryDefaultKey: 'transport' },
  }])], { types: ['EXPENSE'] });
  assert.equal(view.categories[0].iconKey, 'transport');
  assert.equal(view.categories[0].defaultKey, 'transport');
});

test('default categories group by key and use local appearance even with personal entries excluded', () => {
  const local = { syncId: 'local-groceries', name: 'My groceries', type: 'EXPENSE',
    defaultKey: 'groceries', iconKey: 'food', iconColor: '#AA6644' };
  const sharedOperation = {
    ...operation, data: { ...operation.data, categorySyncId: 'remote-a',
      categoryDefaultKey: 'groceries', categoryIconKey: 'groceries', categoryColor: '#335577' },
  };
  const otherOperation = {
    ...sharedOperation, syncId: 'other-expense',
    data: { ...sharedOperation.data, categorySyncId: 'remote-b', categoryName: 'Renamed groceries' },
  };
  const view = mergeSummary(EMPTY_SUMMARY, [snapshot([sharedOperation]), snapshot([otherOperation])],
    { types: ['EXPENSE'], categoryIds: ['remote-a'], strictCategory: true }, [local]);
  assert.deepEqual(view.categories, [local]);
  assert.deepEqual(view.categoryIds, ['local-groceries']);
  assert.deepEqual(view.entries.map((entry) => entry.categorySyncId), ['local-groceries', 'local-groceries']);

  const foreignOnly = mergeSummary(EMPTY_SUMMARY, [snapshot([sharedOperation, otherOperation])], { types: ['EXPENSE'] });
  assert.equal(foreignOnly.categories.length, 1);
  assert.equal(foreignOnly.categories[0].iconColor, '#335577');

  const own = { ...view.entries[0], syncId: 'own-expense' };
  const combined = mergeSummary({ accounts: view.accounts, categories: [local], entries: [own] },
    [snapshot([sharedOperation])], { types: ['EXPENSE'] });
  assert.equal(combined.categories.length, 1);
  assert.deepEqual(combined.entries.map((entry) => entry.categorySyncId), ['local-groceries', 'local-groceries']);
});

test('same-named custom categories with different identifiers remain distinct', () => {
  const operations = ['one', 'two'].map((id) => ({
    ...operation, syncId: id, data: { ...operation.data, categorySyncId: id, categoryDefaultKey: null },
  }));
  const view = mergeSummary(EMPTY_SUMMARY, [snapshot(operations)], { types: ['EXPENSE'] });
  assert.deepEqual(view.categories.map((row) => row.syncId), ['one', 'two']);
});

test('retained history of a former member stays visible without offering their account as a filter', () => {
  const historical = snapshot([operation]);
  historical.shares[0].account = { ...historical.shares[0].account, ownerId: 5, active: false, balanceVisible: false };
  historical.members = [{ userId: 6, username: 'Current member' }];
  const summary = mergeSummary(EMPTY_SUMMARY, [historical], { types: ['EXPENSE'], accountIds: ['account'] });
  assert.equal(summary.entries.length, 1);
  assert.equal(summary.accounts[0].filterAvailable, false);
  assert.deepEqual(summary.accountIds, []);
});

test('hidden balances count unique accounts and exclude accounts visible through another group', async () => {
  const { countUndisclosedBalances } = await import('../src/services/group-account-balances.ts');
  const group = (...ids) => ({ shares: ids.map((accountSyncId) => ({
    account: { accountSyncId, active: true, showBalance: false },
  })) });
  const snapshots = [group('same', 'another'), group('same', 'visible')];
  assert.equal(countUndisclosedBalances(snapshots, [{ syncId: 'visible' }]), 2);
  assert.equal(countUndisclosedBalances(snapshots.slice(1), [{ syncId: 'visible' }]), 1);
});

test('retained corrections are scoped to active groups and preserve the original icon color', () => {
  const historical = snapshot([{ ...operation, data: { ...operation.data, retainedEditable: true } }]);
  historical.shares[0].account = { ...shared, id: 33, color: '#446688', active: false };
  for (const mode of ['ACTIVE', 'ARCHIVED', 'READ_ONLY']) {
    historical.group = { id: 7, name: 'Test', mode };
    const view = mergeSummary(EMPTY_SUMMARY, [historical], { types: ['EXPENSE'] });
    assert.equal(view.accounts[0].iconColor, '#446688');
    assert.equal(view.entries[0].retained?.shareId, mode === 'ACTIVE' ? 33 : undefined);
    assert.equal(view.entries[0].sharedScope, undefined);
  }
});

test('retained transfers keep the two currencies and amounts in the standard editor', async () => {
  const { mergeGroupTransfers } = await import('../src/services/group-transfer-history.ts');
  const leg = (id, currencyCode, direction, amount) => ({
    account: { ...shared, id, accountSyncId: String(id), currencyCode },
    operations: [{ ...operation, entityType: 'TRANSFER', data: { ...operation.data, amount, direction, retainedEditable: true } }],
  });
  const a = leg(1, 'USD', 'OUTGOING', '50');
  const b = leg(2, 'EUR', 'INCOMING', '45');
  for (const shares of [[a, b], [b, a]]) {
    const group = { group: { id: 7, mode: 'ACTIVE' }, accounts: [], shares };
    const [row] = mergeGroupTransfers([], [group], { accountIds: ['2'] }).transfers;
    assert.equal(row.amountMinor, 5000);
    assert.equal(row.targetAmountMinor, 4500);
    assert.equal(row.sourceCurrencyCode, 'USD');
    assert.equal(row.targetCurrencyCode, 'EUR');
    assert.equal(row.disclosedDirection, undefined);
  }
});
