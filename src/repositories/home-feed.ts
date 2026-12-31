import type { SQLiteDatabase } from 'expo-sqlite';
import type { Entry } from '@/models/entry';
import type { EntryQuery } from './entry-repository';
import { summaryEntries, summaryMetadata } from './summary-read';
import { overviewEntries } from './analytics-totals';

export const HOME_PAGE = 100;
export type HomePage = {
  key: string;
  query: EntryQuery;
  rows: Entry[];
  more: boolean;
  revision: number;
};

// Keep this cache local to the mounted screen. Never share results across profiles.
export function createOverviewReader() {
  const values = new Map<string, Promise<Entry[]>>();
  let owner: SQLiteDatabase | undefined;
  let generation: number | undefined;
  return (...args: Parameters<typeof overviewEntries>) => {
    const [db, types, bounds, currency, revision] = args;
    if (owner !== db || generation !== revision) {
      values.clear();
      owner = db;
      generation = revision;
    }
    const key = JSON.stringify([types, bounds, currency]);
    const hit = values.get(key);
    if (hit) return hit;
    const pending = overviewEntries(...args);
    values.set(key, pending);
    if (values.size > 4) values.delete(values.keys().next().value!);
    const discard = () => { if (values.get(key) === pending) values.delete(key); };
    void pending.then(rows => { if (rows.length > 5000) discard(); }, discard);
    return pending;
  };
}

export async function nextHomePage(db: SQLiteDatabase, page: HomePage): Promise<HomePage> {
  if (!page.more) return page;
  const last = page.rows[page.rows.length - 1];
  const after = last && { dateTime: last.dateTime, syncId: last.syncId, amountMinor: last.amountMinor };
  const rows = await summaryEntries(db, { ...page.query, page: { size: HOME_PAGE, after } }, page.revision);
  return { ...page, rows: page.rows.concat(rows), more: rows.length === HOME_PAGE };
}

// Period and filter changes do not change the account and category dictionaries.
export function createMetadataReader() {
  let last: { db: SQLiteDatabase; type: Parameters<typeof summaryMetadata>[1]; revision: number;
    value: ReturnType<typeof summaryMetadata> } | undefined;
  return (...args: Parameters<typeof summaryMetadata>) => {
    const [db, type, revision] = args;
    if (last && last.db === db && last.type === type && last.revision === revision) return last.value;
    const value = summaryMetadata(...args);
    last = { db, type, revision, value };
    void value.catch(() => { if (last?.value === value) last = undefined; });
    return value;
  };
}
