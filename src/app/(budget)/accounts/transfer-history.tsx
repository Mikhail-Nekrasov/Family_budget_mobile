import { InfoMessage } from '@/components/info-message';
import { FormScreen } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useBudgetDownloadRevision } from '@/hooks/use-budget-download-revision';
import { HomeFilters, accountFilterOption } from '@/components/home-filters';
import { PeriodSelector } from '@/components/periods/period-selector';
import { ScreenBackground } from '@/components/screen-background';
import { TransferForm } from '@/components/transfers/transfer-form';
import { TransferHistoryCard } from '@/components/transfers/transfer-history-card';
import { useGroupSummary } from '@/hooks/use-group-summary';
import { EMPTY_SUMMARY, mergeSummary, summaryBounds } from '@/services/group-summary-data';
import { mergeGroupTransfers } from '@/services/group-transfer-history';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import type { EntryPeriod } from '@/models/entry-period';
import type { TransferHistoryItem } from '@/models/transfer';
import { getAccounts, getArchivedAccounts } from '@/repositories/account-repository';
import { getTransferHistory } from '@/repositories/transfer-repository';
import { formatEntryPeriod, periodBounds } from '@/utils/entry-period';

const ALL_TIME: EntryPeriod = { kind: 'all' };

export default function TransferHistoryScreen() {
  const database = useSQLiteContext();
  const downloadRevision = useBudgetDownloadRevision();
  const { locale, translations } = useLanguage();
  const colors = useThemeColors();
  const [query, setQuery] = useState<{ period: EntryPeriod; accountIds: string[] }>({
    period: ALL_TIME,
    accountIds: [],
  });
  const { period, accountIds } = query;
  const [periodVisible, setPeriodVisible] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [editingTransfer, setEditingTransfer] = useState<TransferHistoryItem | null>(null);
  const saving = useRef(false);
  const requestId = useRef(0);
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [transfers, setTransfers] = useState<TransferHistoryItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const palette = { card: colors.surface, text: colors.textPrimary, muted: colors.textSecondary, line: colors.border, accent: colors.accent };

  const loadTransfers = useCallback(async () => {
    const request = ++requestId.current;
    setStatus((current) => current === 'ready' ? current : 'loading');

    try {
      const [rows, current, archived] = await Promise.all([
        getTransferHistory(database, {
          ...periodBounds(query.period),
          accountSyncIds: query.accountIds,
        }),
        getAccounts(database),
        getArchivedAccounts(database),
      ]);
      if (request !== requestId.current) return;

      setTransfers(rows);
      setAccounts([...current, ...archived]);
      setStatus('ready');
    } catch {
      if (__DEV__) console.warn('Failed to load transfer history');
      if (request !== requestId.current) return;

      setStatus((current) => current === 'ready' ? current : 'error');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- An applied download refreshes the focused query.
  }, [downloadRevision, database, query]);

  useFocusEffect(useCallback(() => {
    void loadTransfers();
    return () => { requestId.current += 1; };
  }, [loadTransfers]));

  const { snapshots, includesPersonal, failed: groupFailed } = useGroupSummary();
  const history = mergeGroupTransfers(includesPersonal ? transfers : [], snapshots,
    { ...summaryBounds(periodBounds(period)), accountIds });
  const visibleTransfers = history.transfers.filter(({ syncId }) => !deletedIds.has(syncId));
  const availableAccounts = mergeSummary({
    ...EMPTY_SUMMARY, accounts: includesPersonal ? accounts : [],
  }, snapshots, { types: [] }).accounts;
  const accountOptions = new Map(availableAccounts.filter((account) => account.filterAvailable !== false).map((account) => [account.syncId, accountFilterOption(account)]));
  for (const transfer of visibleTransfers) {
    if (transfer.fromAccountSyncId && !availableAccounts.some((account) => account.syncId === transfer.fromAccountSyncId)) {
      accountOptions.set(transfer.fromAccountSyncId, { id: transfer.fromAccountSyncId, name: transfer.fromName });
    }
    if (transfer.toAccountSyncId && !availableAccounts.some((account) => account.syncId === transfer.toAccountSyncId)) {
      accountOptions.set(transfer.toAccountSyncId, { id: transfer.toAccountSyncId, name: transfer.toName });
    }
  }

  function setPeriod(next: EntryPeriod) {
    setQuery((current) => ({ ...current, period: next }));
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        <View style={styles.filters}>
          <HomeFilters
            accountIds={accountIds}
            accountOptions={Array.from(accountOptions.values())}
            onAccountsChange={(ids) => setQuery((current) => ({ ...current, accountIds: ids }))}
            periodFilter={{
              label: formatEntryPeriod(period, locale, translations.periods.periodAllTime),
              active: period.kind !== 'all',
              onPress: () => setPeriodVisible(true),
              onReset: () => setPeriod(ALL_TIME),
            }}
            palette={palette}
          />
        </View>
        <FlatList
          data={status === 'ready' ? visibleTransfers : []}
          keyExtractor={(transfer) => transfer.syncId}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => (
            <TransferHistoryCard
              transfer={item}
              onPress={(history.personal.has(item.syncId) || item.groupScope || item.retained) ? () => setEditingTransfer(item) : undefined}
            />
          )}
          ListEmptyComponent={status === 'loading' ? (
            <ActivityIndicator
              accessibilityLabel={translations.common.loading}
              color={palette.accent}
              style={styles.loading}
            />
          ) : (
            <InfoMessage tone={status === 'error' || groupFailed ? 'error' : 'info'}>
              {status === 'error' || groupFailed ? translations.transfers.loadTransfersError : translations.transfers.noTransfersInPeriod}
            </InfoMessage>
          )}
        />
        <PeriodSelector
          visible={periodVisible}
          value={period}
          type="TRANSFER"
          onApply={(next) => {
            setPeriod(next);
            setPeriodVisible(false);
          }}
          onCancel={() => setPeriodVisible(false)}
        />
        <FormScreen
          visible={editingTransfer !== null}
          onBack={() => {
            if (!saving.current) setEditingTransfer(null);
          }}
        >
          {editingTransfer && (
            <SafeAreaProvider style={{ flex: 1, backgroundColor: colors.background }}>
              <TransferForm
                accounts={accounts}
                transfer={editingTransfer}
                initialSelection={{
                  fromId: editingTransfer.fromAccountSyncId,
                  toId: editingTransfer.toAccountSyncId,
                }}
                onSavingChange={(value) => { saving.current = value; }}
                onSaved={async (deletedSyncId) => {
                  if (deletedSyncId) {
                    setDeletedIds((current) => new Set(current).add(deletedSyncId));
                    setEditingTransfer(null);
                    return;
                  }
                  await loadTransfers();
                  setEditingTransfer(null);
                }}
                onCancel={() => setEditingTransfer(null)}
              />
            </SafeAreaProvider>
          )}
        </FormScreen>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  filters: { paddingHorizontal: 20, paddingTop: 4 },
  content: { padding: 20, gap: 10 },
  loading: { marginTop: 24 },
});
