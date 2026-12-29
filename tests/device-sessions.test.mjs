import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
const mocks = {
  'expo-crypto': `import {createHash} from 'node:crypto';
    export {randomUUID} from 'node:crypto';
    export const CryptoDigestAlgorithm={SHA256:'sha256'};
    export const digestStringAsync=async (algorithm,text)=>createHash(algorithm).update(text).digest('hex');`,
  'expo-secure-store': `export const WHEN_UNLOCKED_THIS_DEVICE_ONLY=1;
    export async function getItemAsync(key){return globalThis.sessionStore.get(key) ?? null}
    export async function setItemAsync(key,value){globalThis.sessionStore.set(key,value)}
    export async function deleteItemAsync(key){globalThis.sessionStore.delete(key)}`,
  'expo-device': 'export const modelName="iPhone 13"',
  'expo-sqlite': 'export function deleteDatabaseAsync(){throw Error("Unexpected database deletion")}',
  '@/config/api': 'export const API_BASE_URL="https://session.invalid", API_TIMEOUT_MS=2000',
};


registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in mocks) return nextResolve('data:text/javascript,' + encodeURIComponent(mocks[specifier]), context);
    if (specifier === '@react-native-async-storage/async-storage') {
      return nextResolve('data:text/javascript,export default {getItem: async () => null}', context);
    }
    if (specifier === 'expo/fetch') {
      const mock = 'export function fetch(url, options) { return globalThis.sessionFetch(url, options); }';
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
const { createAccount } = await import('../src/repositories/account-repository.ts');
const { createCategory } = await import('../src/repositories/category-repository.ts');
const { createEntry } = await import('../src/repositories/entry-repository.ts');
const { uploadBudgetChanges } = await import('../src/services/upload-budget-changes.ts');
async function createFixture(t, filename = ':memory:') {
  const sqlite = new DatabaseSync(filename);
  t.after(() => { if (sqlite.isOpen) sqlite.close(); });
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
  return { database, sqlite };
}

function fixture(t) {
  globalThis.sessionStore = new Map();
  t.after(() => { delete globalThis.sessionStore; delete globalThis.sessionFetch; });
  const state = { uid: '1', offline: false, revoked: false, ids: [], uploads: [], restores: 0 };
  globalThis.sessionFetch = async (url, options) => {
    const path = new URL(url).pathname;
    if (state.offline) throw Error('Offline');
    if (path === '/api/auth/csrf') return Response.json({ headerName: 'X-CSRF', token: 'test' });
    if (path === '/api/auth/login') {
      state.uid = new URLSearchParams(options.body).get('username') === 'alice' ? '1' : '2';
      state.revoked = false;
      return Response.json({});
    }
    if (path === '/api/auth/mobile/token') {
      state.ids.push(new Headers(options.headers).get('X-Installation-Id'));
      return Response.json({ refreshToken: randomUUID() });
    }
    if (path === '/api/auth/mobile/revoke' || path === '/api/auth/logout') return Response.json({});
    if (path === '/api/auth/mobile/restore') state.restores++;
    if (path === '/api/auth/me' || path === '/api/auth/mobile/restore') {
      return state.revoked ? Response.json({}, { status: 401 })
        : Response.json({ userId: state.uid, username: state.uid === '1' ? 'alice' : 'bob' });
    }
    if (path.startsWith('/api/sync/')) {
      const body = JSON.parse(options.body);
      const entry = body.mutation ?? body;
      state.uploads.push([state.uid, entry.syncId]);
      return Response.json({ id: 33, version: 0, syncId: entry.syncId });
    }
    throw Error(path);
  };
  return state;
}

const restart = () => import('../src/api/api-auth.ts?instance=' + randomUUID());
async function logout(auth) {
  await auth.lockLocalProfile();
  await auth.flushPendingRevocations();
  await auth.closeServerSession();
}

test('installation persists through logout and restart but is distinct in an independent store', async t => {
  const state = fixture(t);
  let auth = await restart();
  await auth.logIn('alice', 'test');
  const first = await auth.readLocalProfile();
  await logout(auth);
  auth = await restart();
  await auth.logIn('alice', 'test');
  assert.notEqual((await auth.readLocalProfile()).token, first.token);
  assert.ok(state.ids[0]);
  assert.equal(state.ids[1], state.ids[0]);
  globalThis.sessionStore = new Map();
  const separate = await restart();
  await separate.logIn('alice', 'test');
  assert.ok(state.ids[2]);
  assert.notEqual(state.ids[2], state.ids[0]);
});

test('offline expense survives rejection, profile switching and restart, then uploads once', async t => {
  const state = fixture(t);
  let auth = await restart();
  await auth.logIn('alice', 'test');
  const dir = mkdtempSync(join(tmpdir(), 'session-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = async () => join(dir, await auth.profileDatabaseName((await auth.readLocalProfile()).user.userId));
  const original = await file();
  const { database, sqlite } = await createFixture(t, original);
  const account = await createAccount(database, {
    name: 'Cash', description: null, currencyCode: 'EUR', iconKey: 'cash',
    iconColor: null, openingBalanceMinor: 10_000, isHidden: 0,
  });
  const category = await createCategory(database, {
    name: 'Food', type: 'EXPENSE', iconKey: 'otherExpense', iconColor: null,
  });
  sqlite.exec('DELETE FROM sync_outbox');
  state.offline = true;
  const token = (await auth.readLocalProfile()).token;
  const expense = await createEntry(database, {
    title: 'Lunch', amountMinor: 2500, type: 'EXPENSE', dateTime: new Date(), description: null,
    accountSyncId: account.syncId, categorySyncId: category.syncId,
  });
  const sync = async db => uploadBudgetChanges(db, await auth.openBudgetSession('1'), () => true);
  await assert.rejects(sync(database));
  assert.equal((await auth.readLocalProfile()).token, token);
  state.offline = false;
  state.revoked = true;
  await assert.rejects(sync(database), { status: 401 });
  assert.equal(state.restores, 1);
  assert.equal((await auth.readLocalProfile()).token, null);
  assert.deepEqual(state.uploads, []);
  await logout(auth);
  await auth.logIn('bob', 'test');
  assert.notEqual(await file(), original);
  const other = await createFixture(t, await file());
  assert.equal(other.sqlite.prepare('SELECT count(*) n FROM entries').get().n, 0);
  await assert.rejects(sync(database), { status: 401 });
  assert.deepEqual(state.uploads, []);
  await logout(auth);
  auth = await restart();
  await auth.logIn('alice', 'test');
  assert.equal(await file(), original);
  assert.equal(new Set(state.ids).size, 1);
  sqlite.close();
  const reopened = await createFixture(t, await file());
  const pending = () => reopened.sqlite.prepare('SELECT count(*) n FROM sync_outbox').get().n;
  assert.equal(pending(), 1);
  assert.equal(await sync(reopened.database), 'complete');
  assert.equal(pending(), 0);
  await sync(reopened.database);
  assert.deepEqual(state.uploads, [['1', expense.syncId]]);
  assert.equal(reopened.sqlite.prepare('SELECT balance_minor FROM accounts').get().balance_minor, 7500);
});
