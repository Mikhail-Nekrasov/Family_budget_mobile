import type { SQLiteDatabase } from 'expo-sqlite';
import type { Entry } from '@/models/entry';
import type { EntryType } from '@/models/entry-type';
import { summaryEntries } from './summary-read';
import { formatLocalDateTime } from './entry-repository';

type Bounds = { from?: Date; to?: Date };
type Total = Pick<Entry, 'amountMinor' | 'type' | 'accountSyncId' | 'categorySyncId' | 'dateTime'>;

async function rebuild(db: SQLiteDatabase, currency: string, first: string, last: string, limit = -1) {
  const meta = await db.getFirstAsync<{ currency: string }>('SELECT currency FROM analytics_meta');
  if (meta?.currency !== currency) {
    await db.execAsync(`
      DELETE FROM analytics_totals;
      INSERT OR IGNORE INTO analytics_dirty SELECT DISTINCT substr(date_time,1,7) FROM entries;
    `);
    await db.runAsync('INSERT OR REPLACE INTO analytics_meta VALUES(1,?)', currency);
  }
  const dirty = await db.getAllAsync<{ month: string }>(
    'SELECT month FROM analytics_dirty WHERE month>=? AND month<? ORDER BY month DESC LIMIT ?', first, last, limit,
  );
  if (!dirty.length) return 0;
  const oldest = dirty[dirty.length - 1].month;
  const newest = dirty[0].month;
  const affected = 'SELECT month FROM analytics_dirty WHERE month BETWEEN ? AND ?';
  await db.runAsync('DELETE FROM analytics_totals WHERE month IN (' + affected + ')', oldest, newest);
  // Range lookups on idx_entries_type_date avoid scanning the whole ledger for one change.
  for (const { month } of dirty) {
    await db.runAsync(`
      INSERT INTO analytics_totals
      SELECT ?, CASE WHEN a.currency_code=? THEN ? || '-01' ELSE substr(e.date_time,1,10) END AS bucket,
             e.type,e.account_sync_id,e.category_sync_id,sum(e.amount_minor),count(*)
      FROM entries e JOIN accounts a ON a.sync_id=e.account_sync_id
      WHERE e.type IN ('INCOME','EXPENSE') AND e.date_time>=? AND e.date_time<?
      GROUP BY bucket,e.type,e.account_sync_id,e.category_sync_id
    `, month, currency, month, month + '-', month + '.');
  }
  await db.runAsync('DELETE FROM analytics_dirty WHERE month BETWEEN ? AND ?', oldest, newest);
  return dirty.length;
}

// Give recent months priority. Release the writer between batches and never
// hold the splash screen open for this optional work.
export async function prepareRecentTotals(db: SQLiteDatabase, currency: string, active: () => boolean) {
  const deadline = Date.now() + 900;
  const size = 8;
  try {
    while (active() && Date.now() < deadline) {
      let count = 0;
      await db.withExclusiveTransactionAsync(async tx => {
        if (active()) count = await rebuild(tx, currency, '', '9999-13', size);
      });
      if (count < size) break;
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  } catch {
    // A concurrent write can win. The foreground read will retry the dirty months.
  }
}

// Only overview charts consume these rows. Detail lists always load real records.
export async function overviewEntries(db: SQLiteDatabase, types: EntryType[], bounds: Bounds, currency: string, revision = 0) {
  const start = bounds.from && new Date(bounds.from);
  if (start && start.getDate() !== 1) start.setMonth(start.getMonth() + 1, 1);
  const end = bounds.to && new Date(bounds.to);
  end?.setDate(1);
  const raw = async (range: Bounds) => (await Promise.all(types.map(type => summaryEntries(db, { type, ...range }, revision)))).flat();
  if (!end || (start && start >= end)) return raw(bounds);

  const first = start ? formatLocalDateTime(start).slice(0, 7) : '';
  const last = formatLocalDateTime(end).slice(0, 7);
  try {
    let rows: Total[] = [];
    await db.withExclusiveTransactionAsync(async tx => {
      await rebuild(tx, currency, first, last);
      // A single-currency ledger needs neither daily FX buckets nor an account join.
      const foreign = await tx.getFirstAsync('SELECT 1 FROM accounts WHERE currency_code<>? LIMIT 1', currency);
      if (!foreign) {
        rows = await tx.getAllAsync<Total>(`
          SELECT type,account AS accountSyncId,category AS categorySyncId,
                 min(day) || 'T00:00:00' AS dateTime,sum(amount) AS amountMinor
          FROM analytics_totals
          WHERE month>=? AND month<? AND type IN (?,?)
          GROUP BY type,account,category
        `, first, last, types[0], types[1] ?? types[0]);
        return;
      }
      rows = await tx.getAllAsync<Total>(`
        SELECT type,account AS accountSyncId,category AS categorySyncId,
               min(day) || 'T00:00:00' AS dateTime,sum(amount) AS amountMinor
        FROM analytics_totals t JOIN accounts a ON a.sync_id=t.account
        WHERE month>=? AND month<? AND type IN (?,?)
        GROUP BY type,account,category,CASE WHEN a.currency_code=? THEN '' ELSE day END
      `, first, last, types[0], types[1] ?? types[0], currency);
    });
    if (rows.some(row => !Number.isSafeInteger(row.amountMinor))) return raw(bounds);
    const entries: Entry[] = rows.map((row, i) => ({
      ...row, syncId: 'summary-' + i, serverId: null, serverVersion: null, title: '', description: null,
    }));
    if (start && bounds.from && bounds.from < start) {
      for (const entry of await raw({ from: bounds.from, to: start })) entries.push(entry);
    }
    if (bounds.to && end < bounds.to) {
      for (const entry of await raw({ from: end, to: bounds.to })) entries.push(entry);
    }
    return entries;
  } catch {
    // Includes SQLite integer overflow and a busy writer. Never substitute partial totals.
    return raw(bounds);
  }
}
