import type { SummarySelection } from '@/services/summary-selection';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';

import { useGroupSummary } from '@/hooks/use-group-summary';
import { EMPTY_SUMMARY, mergeSummary, summaryBounds } from '@/services/group-summary-data';
import { useBudgetDataRevision } from '@/hooks/use-budget-download-revision';

import type { Account } from '@/models/account';
import type { Category } from '@/models/category';
import type { Entry } from '@/models/entry';
import type { EntryPeriod } from '@/models/entry-period';
import type { EntryType } from '@/models/entry-type';
import { getAccounts, getArchivedAccounts } from '@/repositories/account-repository';
import { getCategories } from '@/repositories/category-repository';
import { getEntries } from '@/repositories/entry-repository';
import { getPrimaryCurrency } from '@/repositories/preferences-repository';
import { periodBounds } from '@/utils/entry-period';

type Data = { entries: Entry[]; accounts: Account[]; categories: Category[]; currency: string };
const EMPTY: Data = { entries: [], accounts: [], categories: [], currency: 'EUR' };

export function useAnalyticsEntries(type: EntryType | 'SUMMARY', period: EntryPeriod, categoryId?: string, accountIds?: readonly string[], selection?: SummarySelection) {
  const { snapshots, includesPersonal, loading: groupLoading, failed: groupFailed, hasSelectedGroups, hasAvailableGroups, hideSourcesButton } = useGroupSummary(selection, true);
  const database = useSQLiteContext();
  const downloadRevision = useBudgetDataRevision();
  const queryKey = JSON.stringify([type, period]);
  const [result, setResult] = useState<{ key: string; data: Data | null } | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const bounds = periodBounds(period);
        const types: EntryType[] = type === 'SUMMARY' ? ['EXPENSE', 'INCOME'] : [type];
        const [accounts, archived, categories, entryLists, currency] = await Promise.all([
          getAccounts(database),
          getArchivedAccounts(database),
          Promise.all(types.map((entryType) => getCategories(database, entryType))).then((rows) => rows.flat()),
          Promise.all(types.map((entryType) => getEntries(database, {
            type: entryType,
            ...bounds,
          }))),
          getPrimaryCurrency(database),
        ]);
        const entries = entryLists.flat();
        if (active) setResult({ key: queryKey, data: { accounts: [...accounts, ...archived], categories, entries, currency } });
      } catch (error) {
        console.warn('Failed to load analytics entries', error);
        if (active) setResult({ key: queryKey, data: null });
      }
    }
    void load();
    return () => { active = false; };
  }, [database, type, period, queryKey, downloadRevision]);

  const current = result?.key === queryKey ? result : null;
  const personal = current?.data ?? EMPTY;
  const merged = useMemo(() => mergeSummary(includesPersonal ? personal : EMPTY_SUMMARY, snapshots, {
    types: type === 'SUMMARY' ? ['EXPENSE', 'INCOME'] : [type],
    ...summaryBounds(periodBounds(period)),
    accountIds,
    categoryIds: categoryId ? [categoryId] : undefined,
    strictCategory: Boolean(categoryId),
  }, personal.categories), [accountIds, categoryId, includesPersonal, period, personal, snapshots, type]);
  return {
    data: { ...merged, currency: personal.currency },
    accounts: merged.accounts,
    chartSources: JSON.stringify([includesPersonal, snapshots.map(({ group }) => group?.id)]),
    loading: current === null || groupLoading,
    failed: current?.data === null || (selection !== undefined && groupFailed),
    groupFailed,
    hasSelectedGroups, hasAvailableGroups, hideSourcesButton,
  };
}
