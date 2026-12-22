import { useThemeColors } from '@/hooks/use-theme-colors';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBudgetDownloadRevision } from '@/hooks/use-budget-download-revision';
import { AppSwitch } from '@/components/app-switch';
import { CategoryChart, type ChartSegment } from '@/components/category-chart';
import { GroupSummaryButton } from '@/components/groups/group-summary-button';
import { useGroupSummary } from '@/hooks/use-group-summary';
import { accountsForOverview, countUndisclosedBalances } from '@/services/group-account-balances';
import { CurrencyPickerButton } from '@/components/currency-picker-button';
import { ScreenBackground } from '@/components/screen-background';
import type { CurrencyCode } from '@/constants/currencies';
import { useHomeChartOffset } from '@/hooks/use-home-chart-offset';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import type { ExchangeRateSnapshot } from '@/models/exchange-rate-snapshot';
import { getAccounts, getArchivedAccounts } from '@/repositories/account-repository';
import { getExchangeRateSnapshot } from '@/repositories/exchange-rate-repository';
import { getPrimaryCurrency } from '@/repositories/preferences-repository';
import { calculateAccountOverview } from '@/services/account-overview-service';
import { analyticsChartSize } from '@/utils/analytics-chart-size';
import { formatMoney } from '@/utils/format-money';

const BALANCE_ROW_PADDING = 16;
const BALANCE_ROW_BORDER = 1;
const BALANCE_ROW_HEIGHT = 48;

type OverviewData = {
  accounts: Account[];
  snapshot: ExchangeRateSnapshot | null;
  primaryCurrency: CurrencyCode;
};

function shiftSharedColor(color: string) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  const [red, green, blue] = [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16));
  const components = [red, green, blue].map((value, index) => {
    const next = [blue, red, green][index];
    return Math.round(value * 0.62 + next * 0.28 + 25.5).toString(16).padStart(2, '0');
  });
  return `#${components.join('')}`;
}

export default function AccountOverviewScreen() {
  const database = useSQLiteContext();
  const downloadRevision = useBudgetDownloadRevision();
  const { locale, translations } = useLanguage();
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [chartHeight, setChartHeight] = useState<number>();
  const chartSize = Math.min(analyticsChartSize(width, insets.left, insets.right), Math.max(0, (chartHeight ?? 0) - BALANCE_ROW_HEIGHT));
  const chartTop = useHomeChartOffset();
  const [data, setData] = useState<OverviewData | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode | null>(null);
  const [showHidden, setShowHidden] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;

    async function load() {
      try {
        const [accounts, archived, snapshot, primaryCurrency] = await Promise.all([
          getAccounts(database),
          getArchivedAccounts(database),
          getExchangeRateSnapshot(database),
          getPrimaryCurrency(database),
        ]);
        if (!active) return;
        setData({ accounts: [...accounts, ...archived], snapshot, primaryCurrency });
        setFailed(false);
      } catch (error) {
        console.warn('Failed to load account overview', error);
        if (active) {
          setData(null);
          setFailed(true);
        }
      }
    }

    void load();
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- An applied download refreshes the focused query.
  }, [downloadRevision, database]));

  const { snapshots, includesPersonal, hasSelectedGroups, hasAvailableGroups, hideSourcesButton, loading, failed: groupFailed } = useGroupSummary(undefined, true);
  const currency = selectedCurrency ?? data?.primaryCurrency ?? null;
  const overview = useMemo(() => data && currency && !loading && !groupFailed
    ? calculateAccountOverview(accountsForOverview(data.accounts, snapshots, includesPersonal), currency, data.snapshot)
    : null, [data, currency, loading, groupFailed, snapshots, includesPersonal]);
  const undisclosed = countUndisclosedBalances(snapshots, overview?.all.map(({ account }) => account) ?? []);
  const chartAccounts = showHidden ? overview?.all : overview?.visible;
  const chartTotal = showHidden ? overview?.allTotal : overview?.visibleTotal;
  const personalColors = new Set(data?.accounts.map((account) => account.iconColor?.toUpperCase()));
  const ownIds = new Set(data?.accounts.map((account) => account.syncId));
  const accountSegments: ChartSegment[] = chartAccounts?.flatMap(({ account, amount }) => {
    if (amount === null || amount === 0) return [];
    return [{
      id: account.syncId,
      name: [account.name,
        !ownIds.has(account.syncId) && account.ownerUsername ? `(${account.ownerUsername})` : null,
        account.archivedAt ? `(${translations.accounts.accountArchived})` : null,
      ].filter(Boolean).join(' '),
      color: account.iconColor && !ownIds.has(account.syncId) && personalColors.has(account.iconColor.toUpperCase())
        ? shiftSharedColor(account.iconColor) : account.iconColor,
      amountMinor: amount,
    }];
  }) ?? [];
  const segments = [
    ...accountSegments.filter(({ amountMinor }) => amountMinor > 0),
    ...accountSegments.filter(({ amountMinor }) => amountMinor < 0),
  ];

  function formatTotal(amount: number | null | undefined) {
    return amount == null || !currency ? '—' : formatMoney(amount, currency, locale);
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.screen}>
        <View style={[styles.content, { paddingTop: chartTop }]}>
          {overview && undisclosed > 0 && (
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.notice, { color: colors.textSecondary, top: chartTop - 30 }]}>
              {translations.sharing.undisclosedBalances(undisclosed)}
            </Text>
          )}
          {failed ? (
            <Text style={[styles.message, { color: colors.textSecondary }]}>{translations.accounts.loadAccountsError}</Text>
          ) : (
            <>
              <View style={styles.chart} onLayout={({ nativeEvent }) => setChartHeight(nativeEvent.layout.height)}>
                {chartSize > 0 && (
                  <CategoryChart
                    key={`${currency ?? 'loading'}:${showHidden}`}
                    segments={segments}
                    label={translations.accounts.accountOverviewTotal}
                    totalAmountMinor={chartTotal ?? 0}
                    currencyCode={currency ?? 'EUR'}
                    textColor={colors.textPrimary}
                    mutedColor={colors.textSecondary}
                    trackColor={colors.border}
                    size={chartSize}
                    available={chartTotal != null}
                    loading={!overview && !groupFailed}
                  />
                )}
                <View style={styles.groupSummaryAction}><GroupSummaryButton hasSelectedGroups={hasSelectedGroups} disabled={!hasAvailableGroups} hidden={hideSourcesButton} /></View>
              </View>
              {groupFailed && <Text accessibilityRole="alert" style={[styles.message, { color: colors.textSecondary }]}>{translations.groups.summaryUnavailable}</Text>}
              <View style={styles.totals}>
                {[
                  { label: translations.accounts.accountOverviewWithoutHidden, value: formatTotal(overview?.visibleTotal) },
                  { label: translations.accounts.accountOverviewOnlyHidden, value: showHidden ? formatTotal(overview?.hiddenTotal) : '******' },
                  { label: translations.accounts.accountOverviewAll, value: showHidden ? formatTotal(overview?.allTotal) : '******' },
                ].map(({ label, value }) => (
                  <View
                    key={label}
                    style={[styles.balanceRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <Text style={[styles.balanceLabel, { color: colors.textPrimary }]}>{label}</Text>
                    <Text style={[styles.amount, { color: colors.textPrimary }]}>{value}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.reveal}>
                <AppSwitch
                  label={translations.accounts.showHiddenAccounts}
                  value={showHidden}
                  onValueChange={setShowHidden}
                />
              </View>
            </>
          )}
        </View>
        <View style={styles.footer}>
          <CurrencyPickerButton
            label={translations.common.currency}
            currency={currency}
            onCurrencyChange={setSelectedCurrency}
          />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 20, paddingBottom: 8 + BALANCE_ROW_HEIGHT, gap: 8 },
  chart: { flex: 1, minHeight: 0, alignItems: 'center', marginBottom: -BALANCE_ROW_HEIGHT },
  notice: { position: 'absolute', left: 20, right: 20, textAlign: 'center', fontSize: 14 },
  groupSummaryAction: { position: 'absolute', top: 0, left: 0, zIndex: 1 },
  totals: { gap: 8 },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: BALANCE_ROW_HEIGHT,
    paddingHorizontal: BALANCE_ROW_PADDING,
    paddingVertical: 8,
    borderWidth: BALANCE_ROW_BORDER,
    borderRadius: 16,
  },
  reveal: { paddingHorizontal: BALANCE_ROW_PADDING + BALANCE_ROW_BORDER },
  balanceLabel: { flex: 1, fontSize: 16, fontWeight: '500' },
  amount: {
    flexShrink: 1,
    maxWidth: '52%',
    textAlign: 'right',
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  message: { textAlign: 'center', fontSize: 14 },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8 },
});
