import type { SummarySelection } from '@/services/summary-selection';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useGroupSummary } from '@/hooks/use-group-summary';
import { EMPTY_SUMMARY, mergeSummary, summaryBounds } from '@/services/group-summary-data';
import { useBudgetDataRevision } from '@/hooks/use-budget-download-revision';

import type { Account } from '@/models/account';
import type { Category } from '@/models/category';
import type { Entry } from '@/models/entry';
import type { EntryPeriod } from '@/models/entry-period';
import type { EntryType } from '@/models/entry-type';
import { createMetadataReader, createOverviewReader } from '@/repositories/home-feed';
import { summaryEntries } from '@/repositories/summary-read';
import { periodBounds } from '@/utils/entry-period';

import { exactSearch, type EntryOrder } from '@/utils/entry-search';
import type { EntryQuery } from '@/repositories/entry-repository';

const PAGE = 100;
type Data = { next?: EntryQuery; entries: Entry[]; accounts: Account[]; categories: Category[]; currency: string };
const EMPTY: Data = { entries: [], accounts: [], categories: [], currency: 'EUR' };

export function useAnalyticsEntries(type: EntryType | 'SUMMARY', period: EntryPeriod, categoryId?: string, accountIds?: readonly string[], selection?: SummarySelection, overview = false,
  search = '', order: EntryOrder = 'newest') {
  const { snapshots, includesPersonal, loading: groupLoading, failed: groupFailed, hasSelectedGroups, hasAvailableGroups, hideSourcesButton } = useGroupSummary(selection, true);
  const database = useSQLiteContext();
  const downloadRevision = useBudgetDataRevision();
  const [readMetadata] = useState(createMetadataReader);
  const [readOverview] = useState(createOverviewReader);
  const personalOnly = snapshots.length === 0;
  const pageAccounts = categoryId && personalOnly ? accountIds : undefined;
  const scope = JSON.stringify([type, period, personalOnly, categoryId, overview, pageAccounts]);
  const sqlSearch = personalOnly ? search : '';
  const queryKey = JSON.stringify([scope, sqlSearch, order]);
  const depth = useRef({ key: '', size: PAGE });
  const fetching = useRef<Data | null>(null);
  const [result, setResult] = useState<{ key: string; scope: string; data: Data | null } | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const bounds = periodBounds(period);
        const types: EntryType[] = type === 'SUMMARY' ? ['EXPENSE', 'INCOME'] : [type];
        const meta = await readMetadata(database, type, downloadRevision);
        if (!active) return;
        if (personalOnly && categoryId && type !== 'SUMMARY' && !overview) {
          const selected = pageAccounts?.filter(id => meta.accounts.some(account => account.syncId === id));
          const size = depth.current.key === queryKey ? depth.current.size : PAGE;
          const amountOrder = order === 'largest' || order === 'smallest' ? order : undefined;
          const sameCurrency = !amountOrder || meta.accounts.every(account =>
            (selected?.length && !selected.includes(account.syncId)) || account.currencyCode === meta.currency);
          const query: EntryQuery = {
            type, ...bounds, categorySyncIds: [categoryId], accountSyncIds: selected,
            oldest: order === 'oldest', search: sqlSearch, amountOrder: sameCurrency ? amountOrder : undefined,
            page: sameCurrency && exactSearch(sqlSearch) ? { size } : undefined,
          };
          const entries = await summaryEntries(database, query, downloadRevision);
          if (active) setResult({ key: queryKey, scope, data: { ...meta, entries, next: query.page && entries.length === size ? query : undefined } });
          return;
        }
        const entries = overview && personalOnly
          ? await readOverview(database, types, bounds, meta.currency, downloadRevision)
          : (await Promise.all(types.map(item => summaryEntries(database, {
              type: item, ...bounds,
              categorySyncIds: personalOnly && categoryId ? [categoryId] : undefined,
            }, downloadRevision)))).flat();
        if (active) setResult({ key: queryKey, scope, data: { ...meta, entries } });
      } catch {
        if (__DEV__) console.warn('Failed to load analytics entries');
        if (active) setResult({ key: queryKey, scope, data: null });
      }
    }
    void load();
    return () => { active = false; };
  }, [database, type, period, queryKey, scope, sqlSearch, order, downloadRevision, personalOnly, categoryId, overview, pageAccounts, readOverview, readMetadata]);

  const current = result?.scope === scope ? result : null;
  const personal = current?.data ?? EMPTY;
  async function loadMore() {
    if (current?.key !== queryKey || !personal.next || fetching.current === personal || groupLoading) return;
    fetching.current = personal;
    try {
      const { dateTime, syncId, amountMinor } = personal.entries[personal.entries.length - 1];
      const page = { size: PAGE, after: { dateTime, syncId, amountMinor } };
      const more = await summaryEntries(database, { ...personal.next, page }, downloadRevision);
      const entries = personal.entries.concat(more);
      depth.current = { key: queryKey, size: Math.max(PAGE, entries.length) };
      setResult(previous => previous?.data === personal ? {
        key: queryKey, scope, data: { ...personal, entries, next: more.length === PAGE ? personal.next : undefined },
      } : previous);
    } catch {
      if (__DEV__) console.warn('Failed to load next analytics page');
    } finally {
      if (fetching.current === personal) fetching.current = null;
    }
  }
  const merged = useMemo(() => mergeSummary(includesPersonal ? personal : EMPTY_SUMMARY, snapshots, {
    types: type === 'SUMMARY' ? ['EXPENSE', 'INCOME'] : [type],
    ...summaryBounds(periodBounds(period)),
    accountIds,
    categoryIds: categoryId ? [categoryId] : undefined,
    strictCategory: Boolean(categoryId),
  }, personal.categories), [accountIds, categoryId, includesPersonal, period, personal, snapshots, type]);
  return {
    loadMore,
    personalOnly,
    data: { ...merged, currency: personal.currency },
    accounts: merged.accounts,
    chartSources: JSON.stringify([includesPersonal, snapshots.map(({ group }) => group?.id)]),
    loading: current === null || groupLoading,
    failed: current?.data === null || (selection !== undefined && groupFailed),
    groupFailed,
    hasSelectedGroups, hasAvailableGroups, hideSourcesButton,
  };
}
