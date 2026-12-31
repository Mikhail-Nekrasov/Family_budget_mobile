import { useNetworkState } from 'expo-network';
import { addDatabaseChangeListener, useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import type { Category } from '@/models/category';
import type { Account } from '@/models/account';
import type { Entry } from '@/models/entry';
import type { ExchangeRateSnapshot } from '@/models/exchange-rate-snapshot';
import type { CachedHistoricalRate } from '@/models/historical-exchange-rate';
import { getExchangeRateSnapshot } from '@/repositories/exchange-rate-repository';
import { getHistoricalRates } from '@/repositories/historical-exchange-rate-repository';
import { calculateEntryTotals } from '@/services/entry-summary-service';
import { ensureDailyExchangeRates } from '@/services/exchange-rate-service';
import {
    getHistoricalRequests,
    refreshHistoricalRates,
} from '@/services/historical-exchange-rate-service';

type Props = {
  entries: readonly Entry[];
  accounts: readonly Account[];
  categories: readonly Category[];
  primaryCurrency: string;
  enabled: boolean;
  chartKey: string;
  collectAmounts?: boolean;
  splitByType?: boolean;
};

export function useEntryConversion({
  entries, accounts, categories, primaryCurrency, enabled, chartKey, collectAmounts = false, splitByType = false,
}: Props) {
  const database = useSQLiteContext();
  const network = useNetworkState();
  const online = network.isConnected === true && network.isInternetReachable !== false;
  const [appState, setAppState] = useState(AppState.currentState);
  const [current, setCurrent] = useState<ExchangeRateSnapshot | null>(null);
  const [historical, setHistorical] = useState<CachedHistoricalRate[]>([]);
  const [refreshingCurrent, setRefreshingCurrent] = useState(false);
  const [refreshingHistory, setRefreshingHistory] = useState(false);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  const requestKey = useMemo(
    () => JSON.stringify([...getHistoricalRequests(entries, accounts, primaryCurrency)]),
    [entries, accounts, primaryCurrency],
  );
  const [checkedHistory, setCheckedHistory] = useState<string>();

  useEffect(() => {
    let active = true;
    async function readCurrent() {
      const cached = await getExchangeRateSnapshot(database);
      if (active) setCurrent(cached);
    }
    function refreshCurrent() {
      void readCurrent().catch(() => { if (__DEV__) console.warn('Failed to read saved exchange rates'); });
    }
    refreshCurrent();
    const subscription = addDatabaseChangeListener(({ databaseFilePath, tableName }) => {
      if (databaseFilePath === database.databasePath && tableName === 'exchange_rate_snapshot') refreshCurrent();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [database]);

  useEffect(() => {
    if (!online || appState !== 'active') return;
    let active = true;
    async function loadCurrent() {
      if (!active) return;
      setRefreshingCurrent(true);
      await ensureDailyExchangeRates(database).then((snapshot) => {
        if (active) setCurrent(snapshot);
      }).catch(() => { if (__DEV__) console.warn('Failed to load current exchange rates'); })
        .finally(() => { if (active) setRefreshingCurrent(false); });
    }
    void loadCurrent();
    return () => { active = false; };
  }, [database, online, appState]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const requests = new Map<string, string[]>(JSON.parse(requestKey));
    async function readCache() {
      const rows = await getHistoricalRates(database, [...requests.keys()]);
      if (active) setHistorical(rows);
    }
    async function loadHistory() {
      setRefreshingHistory(true);
      try {
        await readCache();
        if (active && online && appState === 'active') {
          await refreshHistoricalRates(database, requests, readCache, () => active);
        }
      } catch {
        if (__DEV__) console.warn('Failed to load historical exchange rates');
      } finally {
        if (active) {
          setRefreshingHistory(false);
          setCheckedHistory(requestKey);
        }
      }
    }
    if (requests.size) void loadHistory();
    return () => { active = false; };
  }, [database, requestKey, enabled, online, appState]);

  const { totals, amounts } = useMemo(() => {
    const amounts = collectAmounts ? new Map<string, number>() : undefined;
    const totals = splitByType ? null : calculateEntryTotals(entries, accounts, primaryCurrency, historical, current, amounts);
    return { totals, amounts };
  }, [entries, accounts, primaryCurrency, historical, current, splitByType, collectAmounts]);
  const byType = useMemo(() => {
    if (!splitByType) return null;
    const income = entries.filter((entry) => entry.type === 'INCOME');
    const expenses = entries.filter((entry) => entry.type === 'EXPENSE');
    return {
      income: calculateEntryTotals(income, accounts, primaryCurrency, historical, current),
      expenses: calculateEntryTotals(expenses, accounts, primaryCurrency, historical, current),
    };
  }, [entries, accounts, primaryCurrency, historical, current, splitByType]);
  const incomplete = totals?.conversionIncomplete ??
    (byType?.income.conversionIncomplete === true || byType?.expenses.conversionIncomplete === true);
  const loading = incomplete && ((online && appState === 'active' && refreshingCurrent) || (enabled && requestKey !== '[]'
    && (refreshingHistory || checkedHistory !== requestKey)));
  const [lastReady, setLastReady] = useState<{ key: string; totals: typeof totals; byType: typeof byType; categories: readonly Category[] }>();
  const key = JSON.stringify([chartKey, primaryCurrency]);
  if (enabled && !incomplete && (lastReady?.key !== key || lastReady.totals !== totals || lastReady.byType !== byType || lastReady.categories !== categories)) {
    setLastReady({ key, totals, byType, categories });
  }
  const retained = enabled && loading && lastReady?.key === key ? lastReady : undefined;
  const shownTotals = retained ? retained.totals : totals;
  const shownByType = retained ? retained.byType : byType;
  return {
    amounts,
    chartCategories: retained?.categories ?? categories,
    categoryTotals: shownTotals?.categoryTotals ?? new Map<string, number>(),
    conversionIncomplete: incomplete && !retained,
    approximate: shownTotals?.approximate ??
      (shownByType?.income.approximate === true || shownByType?.expenses.approximate === true),
    totalMinor: shownTotals?.totalMinor ?? 0,
    byType: shownByType,
    loading: loading && !retained,
  };
}
