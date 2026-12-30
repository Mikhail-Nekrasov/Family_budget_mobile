import type { SQLiteDatabase } from 'expo-sqlite';
import type { EntryType } from '@/models/entry-type';
import { getAccounts, getArchivedAccounts } from './account-repository';
import { getCategories } from './category-repository';
import { getPrimaryCurrency } from './preferences-repository';
import { getEntries, type EntryQuery } from './entry-repository';

// Share concurrent reads only. A later mount must see changes made while it was absent.
function concurrent<T>() {
  const running = new WeakMap<SQLiteDatabase, Map<string, Promise<T>>>();
  return (db: SQLiteDatabase, key: string, read: () => Promise<T>) => {
    const pending = running.get(db) ?? new Map<string, Promise<T>>();
    running.set(db, pending);
    const previous = pending.get(key);
    if (previous) return previous;
    const promise = read().finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  };
}

async function metadata(db: SQLiteDatabase, type: EntryType | 'SUMMARY') {
  const types: EntryType[] = type === 'SUMMARY' ? ['EXPENSE', 'INCOME'] : [type];
  const [accounts, archived, categories, currency] = await Promise.all([
    getAccounts(db), getArchivedAccounts(db),
    Promise.all(types.map(item => getCategories(db, item))), getPrimaryCurrency(db),
  ]);
  return { accounts: [...accounts, ...archived], categories: categories.flat(), currency };
}
const sharedMetadata = concurrent<Awaited<ReturnType<typeof metadata>>>();
const sharedEntries = concurrent<Awaited<ReturnType<typeof getEntries>>>();

export function summaryMetadata(db: SQLiteDatabase, type: EntryType | 'SUMMARY', revision: number) {
  return sharedMetadata(db, type + revision, () => metadata(db, type));
}

export function summaryEntries(db: SQLiteDatabase, query: EntryQuery, revision: number) {
  return sharedEntries(db, JSON.stringify([revision, query]), () => getEntries(db, query));
}
