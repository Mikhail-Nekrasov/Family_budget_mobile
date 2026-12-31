import { fixedChartSize } from '@/utils/display-settings';
import { useDisplayPreferences } from '@/components/display-preferences';
import { PinnedPanel } from '@/components/pinned-panel';
import { InfoMessage } from '@/components/info-message';
import { StartupEmptyLayout, useStartupScreenLayout } from '@/components/startup-layout';
import { MenuButton } from '@/components/menu-button';
import { useOffline } from '@/hooks/use-offline';
import { FormScreen } from '@/components/form-screen';
import { GroupSummarySources } from '@/components/groups/group-summary-sources';
import type { SummarySelection } from '@/services/summary-selection';
import { useHeaderColor, useThemeColors } from '@/hooks/use-theme-colors';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { resetCaption } from '@/utils/entry-search';
import { ANALYTICS_LABEL_FLEX, MetricValues } from '@/components/analytics/metric-values';
import { PeriodSummary } from '@/components/analytics/period-summary';
import { CategoryChart } from '@/components/category-chart';
import { EntryCardSurface } from '@/components/entry-card-surface';
import { GroupSummaryButton } from '@/components/groups/group-summary-button';
import { ChartReturnButton, useChartReturn } from '@/components/chart-return';
import { HomeFilters, accountFilterOption } from '@/components/home-filters';
import { IconBadge } from '@/components/icons/icon-badge';
import { PeriodSelector } from '@/components/periods/period-selector';
import { ScreenBackground } from '@/components/screen-background';
import { ScreenTabs } from '@/components/screen-tabs';
import { useAnalyticsEntries } from '@/hooks/use-analytics-entries';
import { useEntryConversion } from '@/hooks/use-entry-conversion';
import { useLanguage } from '@/hooks/use-language';
import type { EntryPeriod } from '@/models/entry-period';
import type { EntryType } from '@/models/entry-type';
import { analyticsChartSize } from '@/utils/analytics-chart-size';
import { periodAt, shiftAnchor, type QuickPeriod } from '@/utils/analytics-period';
import { getCategoryName } from '@/utils/category-name';
import { formatEntryPeriod, parsePeriodDate } from '@/utils/entry-period';
import { formatMoney } from '@/utils/format-money';

type CustomPeriod = Extract<EntryPeriod, { kind: 'range' | 'all' }>;

export default function AnalyticsRoute() {
  const { fromGroup, launch } = useLocalSearchParams<{ fromGroup?: string; launch?: string }>();
  const groupId = typeof fromGroup === 'string' && /^[1-9]\d*$/.test(fromGroup) ? Number(fromGroup) : undefined;
  const initialGroup = Number.isSafeInteger(groupId) ? groupId : undefined;
  const { translations } = useLanguage();
  const header = useHeaderColor();
  const colors = useThemeColors();
  return (
    <View style={styles.screen}>
      <SafeAreaView edges={['top', 'left', 'right']} style={{ backgroundColor: header }}>
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <MenuButton />
          <Text accessibilityRole="header" style={[styles.screenTitle, { color: colors.textPrimary }]}>
            {translations.navigation.analytics}
          </Text>
          <View style={styles.topBarSpacer} />
        </View>
      </SafeAreaView>
      <AnalyticsScreen key={initialGroup === undefined ? 'analytics' : `${initialGroup}:${launch ?? ''}`} initialGroup={initialGroup} />
    </View>
  );
}

function AnalyticsScreen({ initialGroup }: { initialGroup?: number }) {
  const { translations, locale, language } = useLanguage();
  const router = useRouter();
  const [selection, setSelection] = useState<SummarySelection | undefined>(() => initialGroup === undefined
    ? undefined : { includesPersonal: false, groupIds: [initialGroup] });
  const [sourcesVisible, setSourcesVisible] = useState(false);
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const normalSize = analyticsChartSize(width, insets.left, insets.right);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [type, setType] = useState<EntryType | 'SUMMARY'>(initialGroup === undefined ? 'EXPENSE' : 'SUMMARY');
  const [kind, setKind] = useState<QuickPeriod>('month');
  const [anchor, setAnchor] = useState(() => new Date());
  const [customPeriod, setCustomPeriod] = useState<CustomPeriod | null>(() => initialGroup === undefined ? null : { kind: 'all' });
  const [rangeVisible, setRangeVisible] = useState(false);
  const period = useMemo(() => customPeriod ?? periodAt(kind, anchor), [customPeriod, kind, anchor]);
  const offline = useOffline();
  const { data, accounts, loading, failed, groupFailed, chartSources, hasSelectedGroups, hasAvailableGroups, hideSourcesButton } = useAnalyticsEntries(type, period, undefined, accountIds, selection, true);
  if (!offline && !loading && !failed && !groupFailed && data.accountIds.length !== accountIds.length) {
    setAccountIds(data.accountIds);
  }
  const { categoryTotals, chartCategories, totalMinor, byType, conversionIncomplete, loading: converting } = useEntryConversion({
    entries: data.entries,
    accounts: data.accounts,
    categories: data.categories,
    primaryCurrency: data.currency,
    enabled: !loading && !failed,
    chartKey: JSON.stringify([type, period, accountIds, selection, chartSources]),
    splitByType: type === 'SUMMARY',
  });

  const palette = { text: colors.textPrimary, muted: colors.textSummary, line: colors.border, card: colors.surface, accent: colors.accent, tint: colors.summaryTint };
  const chartKey = JSON.stringify([type, period, data.currency, accountIds]);
  const available = !loading && !failed && !conversionIncomplete;
  const segments = useMemo(() => chartCategories.map(category => ({
    id: category.syncId, name: getCategoryName(category, language), color: category.iconColor,
    amountMinor: categoryTotals.get(category.syncId) ?? 0,
  })).filter(segment => segment.amountMinor > 0), [chartCategories, categoryTotals, language]);
  const rows = useMemo(() => {
    const ids = new Set(data.entries.map(entry => entry.categorySyncId));
    return data.categories.filter(category => ids.has(category.syncId)).map(category => ({
      category, id: category.syncId, name: getCategoryName(category, language),
      color: category.iconColor, amountMinor: categoryTotals.get(category.syncId) ?? 0,
    })).sort((a, b) => b.amountMinor - a.amountMinor || a.name.localeCompare(b.name, locale));
  }, [data.entries, data.categories, categoryTotals, language, locale]);
  const shareFormatter = useMemo(() => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }), [locale]);
  const dateLabel = formatEntryPeriod(period, locale, translations.periods.periodAllTime);
  const modes = [
    { value: 'day', label: translations.periods.periodDay },
    { value: 'week', label: translations.periods.periodWeek },
    { value: 'month', label: translations.periods.periodMonth },
    { value: 'year', label: translations.periods.periodYear },
    { value: 'range', label: translations.periods.periodTitle },
  ] as const;

  function arrow(direction: -1 | 1) {
    const next = shiftAnchor(kind, anchor, direction);
    const disabled = next === anchor;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={direction === -1 ? translations.periods.periodPrevious : translations.periods.periodNext}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setAnchor(next)}
        style={[styles.arrow, { opacity: disabled ? 0.3 : 1 }]}
      >
        <Text style={[styles.arrowText, { color: palette.accent }]}>{direction === -1 ? '‹' : '›'}</Text>
      </Pressable>
    );
  }

  const summary = type === 'SUMMARY';
  const { settings } = useDisplayPreferences();
  const pinned = settings.pinAnalyticsChart && !summary;
  const [viewport, setViewport] = useState(0);
  const chartSize = pinned ? fixedChartSize(normalSize, viewport, insets.bottom, false) : normalSize;
  const { list, onScroll, visible: showReturn, goUp } = useChartReturn<(typeof rows)[number]>(JSON.stringify([type, period, accountIds, selection, pinned]), pinned ? null : chartSize + 48);

  const [panelTop, setPanelTop] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [errorHeight, setErrorHeight] = useState(0);
  const bottom = insets.bottom + (summary ? 8 : 72);
  const renderFilters = (compact: boolean) => (
    <HomeFilters
      compactReset={compact}
      accountIds={data.accountIds}
      onAccountsChange={setAccountIds}
      accountOptions={accounts.filter((account) => account.filterAvailable !== false).map(accountFilterOption)}
      palette={palette}
      renderAccountTrigger={(open) => (
        <View
          pointerEvents="box-none"
          style={[styles.accountActions, { top: chartSize * 0.89 - 24 }]}
        >
          <AppButton nativeGlass iconOnly rightIcon="accountFilter"
            title={data.accountIds.length ? translations.filters.selectedAccounts(data.accountIds.length) : translations.filters.allAccounts}
            variant={data.accountIds.length ? 'primary' : 'default'} onPress={open} />
          {compact && data.accountIds.length > 0 && (
            <View style={styles.roundReset}>
              <AppButton nativeGlass iconOnly smallCircle rightIcon="decline" title={resetCaption(translations.filters.resetFilters, [translations.navigation.accounts])}
                onPress={() => setAccountIds([])} />
            </View>
          )}
        </View>
      )}
    />
  );
  const markReady = useStartupScreenLayout('analytics', !loading);
  const dashboardHeader = (
    <View style={styles.header}>
      <View accessibilityRole="tablist" style={styles.modes}>
        {modes.map(({ value, label }) => {
          const selected = value === 'range' ? customPeriod !== null : period.kind === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => {
                if (value === 'range') setRangeVisible(true);
                else {
                  setKind(value);
                  setCustomPeriod(null);
                }
              }}
              style={[styles.mode, { borderColor: selected ? palette.accent : palette.line, backgroundColor: selected ? palette.tint : palette.card }]}
            >
              <Text style={[styles.modeText, { color: selected ? palette.accent : palette.text }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.period}>
        {!customPeriod && arrow(-1)}
        {customPeriod ? (
          <Pressable accessibilityRole="button" onPress={() => setRangeVisible(true)} style={styles.date}>
            <Text style={[styles.dateText, { color: palette.accent }]}>{dateLabel}</Text>
          </Pressable>
        ) : (
          <Text style={[styles.date, styles.dateText, { color: palette.text }]}>{dateLabel}</Text>
        )}
        {!customPeriod && arrow(1)}
      </View>
      <View style={styles.chartPanel} onLayout={event => setPanelTop(event.nativeEvent.layout.y)}>
        {type === 'SUMMARY' ? (
          <PeriodSummary
            renderFilters={renderFilters}
            availableHeight={viewport - bottom - styles.content.paddingTop - panelTop
              - (groupFailed && !failed ? errorHeight : 0)}
            filtered={data.accountIds.length > 0}
            key={chartKey}
            size={chartSize}
            currency={data.currency}
            income={!loading && !failed && byType && !byType.income.conversionIncomplete ? byType.income.totalMinor : null}
            expenses={!loading && !failed && byType && !byType.expenses.conversionIncomplete ? byType.expenses.totalMinor : null}
            loading={loading || converting}
            failed={failed}
          />
        ) : (
          <View style={styles.chart}>
            <CategoryChart
              selectionKey={chartKey}
              segments={segments}
              totalAmountMinor={totalMinor}
              label={type === 'EXPENSE' ? translations.entries.expenses : translations.entries.income}
              currencyCode={data.currency}
              textColor={palette.text}
              mutedColor={palette.muted}
              trackColor={palette.line}
              size={chartSize}
              available={available}
              loading={loading || converting}
            />
          </View>
        )}
        {type !== 'SUMMARY' && renderFilters(false)}
        {groupFailed && !failed && <InfoMessage onLayout={event => setErrorHeight(event.nativeEvent.layout.height)}
          tone={offline ? 'info' : 'error'}>{translations.groups.summaryUnavailable}</InfoMessage>}
        <View style={styles.groupSummaryAction}>
          <GroupSummaryButton hasSelectedGroups={hasSelectedGroups} disabled={!hasAvailableGroups} hidden={hideSourcesButton}
            onOpenSources={selection ? () => setSourcesVisible(true) : undefined} />
        </View>
      </View>
    </View>
  );

  return (
    <ScreenBackground>
      <StartupEmptyLayout onLayout={markReady} />
      <SafeAreaView edges={['left', 'right']} style={styles.screen}>
        <View style={styles.fixedTabs}>
          <ScreenTabs<EntryType | 'SUMMARY'>
            options={[
              { value: 'EXPENSE', label: translations.entries.expenses },
              { value: 'INCOME', label: translations.entries.income },
              { value: 'SUMMARY', label: translations.analytics.analyticsSummary },
            ]}
            value={type}
            onChange={setType}
            style={styles.tabs}
            singleLine
          />
        </View>
        <View style={styles.screen} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
        {pinned && (
          <PinnedPanel>
            <View style={[styles.content, { paddingBottom: styles.content.gap }]}>{dashboardHeader}</View>
          </PinnedPanel>
        )}
        <FlatList
          ref={list}
          onScroll={onScroll}
          scrollEventThrottle={32}
          style={styles.screen}
          data={summary ? [] : rows}
          onContentSizeChange={(_width, height) => setContentHeight(height)}
          scrollEnabled={!summary || contentHeight > viewport}
          bounces={!summary}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          automaticallyAdjustsScrollIndicatorInsets={false}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[styles.content, pinned && { paddingTop: 0 }, { paddingBottom: bottom }]}
          ListHeaderComponent={pinned ? undefined : dashboardHeader}
          ListEmptyComponent={loading || type === 'SUMMARY' ? undefined : (
            <InfoMessage tone={failed ? 'error' : 'info'}>
              {failed ? translations.entries.loadEntriesError : translations.periods.noEntriesInPeriod}
            </InfoMessage>
          )}
          renderItem={({ item }) => {
            if (type === 'SUMMARY') return null;
            const share = available && totalMinor > 0 ? shareFormatter.format(item.amountMinor / totalMinor) : '—';
            const amount = available ? formatMoney(item.amountMinor, data.currency, locale) : '—';
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${share}, ${amount}`}
                onPress={() => router.push({
                  pathname: '/analytics/entries',
                  params: { categoryId: item.id, type, period: JSON.stringify(period), accounts: JSON.stringify(data.accountIds), sources: selection ? JSON.stringify(selection) : undefined },
                })}
                style={({ pressed }) => [
                  styles.card,
                  { opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <EntryCardSurface />
                <View style={styles.category}>
                  <IconBadge kind="category" iconKey={item.category.iconKey} color={item.color} size={40} />
                  <View style={styles.name}>
                    {item.name.trim().split(/ +/).map((word, index) => (
                      <Text key={index} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}
                        style={[styles.word, { color: palette.text }]}>{word}</Text>
                    ))}
                  </View>
                </View>
                <MetricValues amount={amount} share={share} textColor={palette.text} shareColor={palette.muted} />
              </Pressable>
            );
          }}
        />
        </View>
        {!summary && showReturn && rows.length > 0 && <ChartReturnButton pinned={pinned} onPress={goUp} />}
      </SafeAreaView>
      <PeriodSelector
        visible={rangeVisible}
        rangeOnly
        value={period}
        type={type}
        onApply={(next) => {
          if (next.kind === 'range' || next.kind === 'all') {
            setCustomPeriod(next);
            if (next.kind === 'range') setAnchor(parsePeriodDate(next.through));
          }
          setRangeVisible(false);
        }}
        onCancel={() => setRangeVisible(false)}
      />
      <FormScreen visible={sourcesVisible} onBack={() => setSourcesVisible(false)}>
        {sourcesVisible && selection && <GroupSummarySources selection={selection}
          onApply={(value) => { setAccountIds([]); setSelection(value); }} onClose={() => setSourcesVisible(false)} />}
      </FormScreen>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  screenTitle: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '600' },
  topBarSpacer: { width: 48 },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 20, gap: 8 },
  header: { gap: 3 },
  fixedTabs: { paddingHorizontal: 16, paddingTop: 12 },
  tabs: { flex: 0, flexBasis: 'auto' },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  mode: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, paddingHorizontal: 7, borderWidth: 1, borderRadius: 10 },
  modeText: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  period: { flexDirection: 'row', alignItems: 'center', minHeight: 36 },
  arrow: { width: 44, height: 36, alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 30, lineHeight: 36 },
  date: { flex: 1 },
  dateText: { textAlign: 'center', fontSize: 15, fontWeight: '600' },
  groupSummaryAction: { position: 'absolute', top: 0, left: 0, zIndex: 1 },
  chartPanel: { position: 'relative' },
  accountActions: { position: 'absolute', left: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  roundReset: { width: 48, height: 48, justifyContent: 'flex-end', alignItems: 'flex-start' },
  chart: { alignItems: 'center', paddingBottom: 8 },
  card: { minHeight: 62, borderRadius: 16, overflow: 'hidden', padding: 12, flexDirection: 'row', alignItems: 'center' },
  category: { flex: ANALYTICS_LABEL_FLEX * 1.24, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, marginRight: 6, flexDirection: 'row', flexWrap: 'wrap', columnGap: 4, alignItems: 'baseline' },
  word: { maxWidth: '100%', fontSize: 15, fontWeight: '500' },
});
