import { fixedChartSize, searchTop } from '@/utils/display-settings';
import { useDisplayPreferences } from '@/components/display-preferences';
import { PinnedPanel } from '@/components/pinned-panel';
import { InfoMessage } from '@/components/info-message';
import { useOffline } from '@/hooks/use-offline';
import { GroupInvitationsButton } from '@/components/groups/group-invitations-button';
import { useGroupDirectory } from '@/components/groups/group-directory';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { AccountForm } from '@/components/accounts/account-form';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormScreen } from '@/components/form-screen';
import { useHeaderColor, useThemeColors } from '@/hooks/use-theme-colors';
import { CategoryChart, type ChartSegment } from '@/components/category-chart';
import { EntryForm, type EntryFormProps } from '@/components/entries/entry-form';
import { EntryCard } from '@/components/entry-card';
import { GroupSummaryButton } from '@/components/groups/group-summary-button';
import { useGroupSummary } from '@/hooks/use-group-summary';
import { EMPTY_SUMMARY, mergeSummary, summaryBounds } from '@/services/group-summary-data';
import { ChartReturnButton, useChartReturn } from '@/components/chart-return';
import { EntrySearchField, EntryTools, SearchCollapse, useEntrySearch } from '@/components/entry-search';
import { exactSearch, matchesSearch, orderEntries } from '@/utils/entry-search';
import { HomeFilters, accountFilterOption } from '@/components/home-filters';
import { MenuButton } from '@/components/menu-button';
import { PeriodSelector } from '@/components/periods/period-selector';
import { ScreenBackground } from '@/components/screen-background';
import { ScreenTabs } from '@/components/screen-tabs';
import { StartupEmptyLayout, useStartupScreenLayout } from '@/components/startup-layout';
import { getOtherCategoryIconKey } from '@/constants/category-icons';
import { useEntryConversion } from '@/hooks/use-entry-conversion';
import {
  dashboardChartSize,
  HOME_CHART_TOP_GAP,
  reportHomeChartRowHeight,
} from '@/hooks/use-home-chart-offset';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import type { Category } from '@/models/category';
import type { Entry } from '@/models/entry';
import type { EntryPeriod } from '@/models/entry-period';
import type { EntryType } from '@/models/entry-type';
import { createMetadataReader, createOverviewReader, HOME_PAGE, nextHomePage, type HomePage } from '@/repositories/home-feed';
import { prepareRecentTotals } from '@/repositories/analytics-totals';
import { summaryEntries } from '@/repositories/summary-read';
import { getCategoryName } from '@/utils/category-name';
import {
  currentMonthPeriod,
  formatEntryPeriod,
  initialEntryDateForPeriod,
  periodBounds,
  shiftPeriod
} from '@/utils/entry-period';
import { getCurrencySymbol } from '@/utils/format-money';

import { useBudgetDataRevision } from '@/hooks/use-budget-download-revision';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import {
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets
} from 'react-native-safe-area-context';

export default function HomeScreen() {
  const { translations, locale, language } = useLanguage();
  const [type, setType] = useState<EntryType>('EXPENSE');
  const [period, setPeriod] = useState<EntryPeriod>(() => currentMonthPeriod());
  const [periodVisible, setPeriodVisible] = useState(false);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [createVisible, setCreateVisible] = useState(false);
  const [initialEntryDate, setInitialEntryDate] = useState<Date>();
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [sharedEntry, setSharedEntry] = useState<EntryFormProps['shared']>();
  const entrySaving = useRef(false);

  const database = useSQLiteContext();
  const downloadRevision = useBudgetDataRevision();

  const [localAccounts, setAccounts] = useState<Account[]>([]);
  const [localCategories, setCategories] = useState<Category[]>([]);
  const [localEntries, setEntries] = useState<Entry[]>([]);
  const [primaryCurrency, setPrimaryCurrency] = useState('EUR');

  const offline = useOffline();
  const { snapshots, includesPersonal, loading: groupLoading, failed: groupFailed, hasSelectedGroups, hasAvailableGroups, hideSourcesButton } = useGroupSummary(undefined, true);
  const search = useEntrySearch();
  const personalOnly = includesPersonal && snapshots.length === 0;
  const amountOrder: HomePage['query']['amountOrder'] = search.order === 'largest' || search.order === 'smallest' ? search.order : undefined;
  const oldest = search.order === 'oldest';
  const sqlSearch = personalOnly ? search.query : '';
  const scope = JSON.stringify([type, period, personalOnly, accountIds, categoryIds]);
  const queryKey = JSON.stringify([scope, amountOrder, sqlSearch, oldest]);
  const [readMetadata] = useState(createMetadataReader);
  const [readOverview] = useState(createOverviewReader);
  const [page, setPage] = useState<HomePage>();
  const loadingPage = useRef<HomePage | undefined>(undefined);
  const depth = useRef({ key: '', count: HOME_PAGE });
  const [groupDepth, setGroupDepth] = useState({ key: '', count: HOME_PAGE });
  const [loaded, setLoaded] = useState<{ key: string; scope: string; paged: boolean; query: string; status: 'ready' | 'error' }>();
  const status = loaded?.scope === scope ? loaded.status : 'loading';
  const { user } = useBudgetAuth();
  const { refreshInvitations, inboxCount } = useGroupDirectory();
  useFocusEffect(useCallback(() => { void refreshInvitations(); }, [refreshInvitations]));
  const focused = useIsFocused();
  const [firstAccountVisible, setFirstAccountVisible] = useState(false);

  useEffect(() => {
    if (!focused || !user || status !== 'ready' || localAccounts.length !== 0 || createVisible) return;
    let active = true;
    const key = `first-account-offered.${user.userId}`;
    void AsyncStorage.getItem(key).then(async (offered) => {
      if (!active || offered) return;
      await AsyncStorage.setItem(key, 'yes');
      if (active) setFirstAccountVisible(true);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [createVisible, focused, localAccounts.length, status, user]);

  const colors = useThemeColors();
  const header = useHeaderColor();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const normalSize = dashboardChartSize(width, insets.left, insets.right);
  const palette = { background: colors.background, card: colors.surface, text: colors.textPrimary, muted: colors.textSecondary, line: colors.border, accent: colors.accent, icon: colors.iconBackground };

  const periodLabel = formatEntryPeriod(period, locale, translations.periods.periodAllTime);
  const previousAvailable = shiftPeriod(period, -1) !== period;
  const nextAvailable = shiftPeriod(period, 1) !== period;

  useEffect(() => {
    let active = true;

    async function loadHome() {
      try {
        async function readHome() {
          const meta = await readMetadata(database, type, downloadRevision);
          const bounds = periodBounds(period);
          const query = {
            type, ...bounds, oldest, amountOrder, search: sqlSearch,
            accountSyncIds: accountIds.filter(id => meta.accounts.some(item => item.syncId === id)),
            categorySyncIds: categoryIds.filter(id => meta.categories.some(item => item.syncId === id)),
          } as const;
          const sameCurrency = !amountOrder || meta.accounts.every(account =>
            (query.accountSyncIds.length > 0 && !query.accountSyncIds.includes(account.syncId)) ||
            account.currencyCode === meta.currency);
          if (!personalOnly || !exactSearch(sqlSearch) || !sameCurrency) {
            const loadedEntries = await summaryEntries(database, personalOnly
              ? { ...query, amountOrder: undefined } : { type, ...bounds }, downloadRevision);
            return { meta, loadedEntries, first: undefined };
          }
          const firstPage = async () => {
            let next: HomePage = { key: queryKey, query, revision: downloadRevision, rows: [], more: true };
            const count = depth.current.key === queryKey ? depth.current.count : HOME_PAGE;
            do {
              next = await nextHomePage(database, next);
            } while (active && next.more && next.rows.length < count);
            return next;
          };
          const [loadedEntries, first] = await Promise.all([
            sqlSearch
              ? summaryEntries(database, { ...query, chartCurrency: meta.currency }, downloadRevision)
              : readOverview(database, [type], bounds, meta.currency, downloadRevision),
            firstPage(),
          ]);
          return { meta, loadedEntries, first };
        }
        const { meta, loadedEntries, first } = await readHome();
        if (!active) return;
        depth.current = { key: queryKey, count: first?.rows.length ?? HOME_PAGE };
        setPage(first);
        setPrimaryCurrency(meta.currency);
        setAccounts(meta.accounts);
        setCategories(meta.categories);
        setEntries(loadedEntries);
        setLoaded({ key: queryKey, scope, paged: !!first, query: sqlSearch, status: 'ready' });
      } catch {
        if (__DEV__) console.warn('Failed to load home data');

        if (active) {
          setPage(undefined);
          setEntries([]);
          setLoaded({ key: queryKey, scope, paged: false, query: sqlSearch, status: 'error' });
        }
      }
    }

    void loadHome();

    return () => {
      active = false;
    };
  }, [database, downloadRevision, period, queryKey, scope, oldest, personalOnly, sqlSearch, type, accountIds, categoryIds, amountOrder, readOverview, readMetadata]);

  const prepared = useRef(false);
  useEffect(() => {
    if (status !== 'ready' || prepared.current) return;
    let active = true;
    const timer = setTimeout(() => {
      prepared.current = true;
      void prepareRecentTotals(database, primaryCurrency, () => active);
    }, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [database, primaryCurrency, status]);

  const summary = useMemo(() => mergeSummary(
    includesPersonal ? { accounts: localAccounts, categories: localCategories, entries: status === 'ready' ? localEntries : [] } : EMPTY_SUMMARY,
    snapshots, { types: [type], ...summaryBounds(periodBounds(period)), accountIds, categoryIds }, localCategories,
  ), [accountIds, categoryIds, includesPersonal, localAccounts, localCategories, localEntries, period, snapshots, status, type]);
  const { accounts, categories } = summary;
  const mixedSearch = personalOnly ? '' : search.query;
  const entries = useMemo(() => {
    if (!mixedSearch) return summary.entries;
    const words = mixedSearch.split(' ');
    return summary.entries.filter(entry => matchesSearch(entry, words));
  }, [mixedSearch, summary.entries]);

  if (!offline && status === 'ready' && !groupLoading && !groupFailed) {
    if (summary.accountIds.length !== accountIds.length) setAccountIds(summary.accountIds);
    if (summary.categoryIds.length !== categoryIds.length || summary.categoryIds.some((id, index) => id !== categoryIds[index])) setCategoryIds(summary.categoryIds);
  }

  const accountsById = useMemo(() => new Map(accounts.map(account => [account.syncId, account])), [accounts]);
  const categoriesById = useMemo(() => new Map(categories.map(category => [category.syncId, category])), [categories]);
  const markStartupLayout = useStartupScreenLayout('home', status !== 'loading');

  const chartCurrencyCode = primaryCurrency;

  const {
    amounts, categoryTotals,
    chartCategories,
    conversionIncomplete,
    totalMinor,
    loading: converting,
  } = useEntryConversion({
    entries,
    accounts,
    categories,
    primaryCurrency,
    enabled: status === 'ready' && !groupLoading,
    collectAmounts: search.amount && !loaded?.paged,
    chartKey: JSON.stringify([type, period, loaded?.query, mixedSearch, accountIds, categoryIds, includesPersonal, snapshots.map(({ group }) => group?.id)]),
  });

  const listKey = JSON.stringify([queryKey, mixedSearch, search.order]);
  const groupLimit = groupDepth.key === listKey ? groupDepth.count : HOME_PAGE;
  const ordered = useMemo(() => loaded?.paged ? entries : orderEntries(entries, search.order, amounts),
    [loaded?.paged, entries, search.order, amounts]);
  const visibleEntries = useMemo(() => {
    if (loaded?.paged && status === 'ready') return page?.key === loaded.key ? page.rows : [];
    if (status !== 'ready') return [];
    return ordered.filter(entry => accountsById.has(entry.accountSyncId)).slice(0, groupLimit);
  }, [accountsById, ordered, groupLimit, page, loaded, status]);
  async function loadMore() {
    if (loaded?.key !== queryKey || status !== 'ready' || groupLoading) return;
    if (!loaded.paged) {
      if (visibleEntries.length === groupLimit) setGroupDepth({ key: listKey, count: groupLimit + HOME_PAGE });
      return;
    }
    if (!page?.more || page.key !== queryKey || page.revision !== downloadRevision || loadingPage.current === page) return;
    loadingPage.current = page;
    try {
      const next = await nextHomePage(database, page);
      depth.current = { key: page.key, count: next.rows.length };
      setPage(current => current === page ? next : current);
    } catch {
      if (__DEV__) console.warn('Failed to load next home page');
    } finally {
      if (loadingPage.current === page) loadingPage.current = undefined;
    }
  }
  const segments = useMemo<ChartSegment[]>(() => chartCategories
    .map((category) => ({
      id: category.syncId,
      name: getCategoryName(category, language),
      color: category.iconColor,
      amountMinor: categoryTotals.get(category.syncId) ?? 0,
    }))
    .filter((segment) => segment.amountMinor > 0), [chartCategories, categoryTotals, language]);

  const formatEntryAmount = useMemo(() => {
    const formats = new Map<string, { digits: number; formatter: Intl.NumberFormat }>();
    for (const { currencyCode } of accounts) {
      if (formats.has(currencyCode)) continue;
      const digits = new Intl.NumberFormat(locale, {
        style: 'currency', currency: currencyCode,
      }).resolvedOptions().maximumFractionDigits ?? 2;
      formats.set(currencyCode, { digits, formatter: new Intl.NumberFormat(locale, {
        minimumFractionDigits: digits, maximumFractionDigits: digits,
      }) });
    }
    return (amountMinor: number, currencyCode: string) => {
      const { formatter, digits } = formats.get(currencyCode)!;
      return formatter.format(amountMinor / 10 ** digits);
    };
  }, [accounts, locale]);

  const { settings: { pinHomeChart: pinned } } = useDisplayPreferences();
  const [viewport, setViewport] = useState(0);
  const [fieldHeight, setFieldHeight] = useState(58);
  const chartSize = pinned ? fixedChartSize(normalSize, viewport, insets.bottom, true) : normalSize;
  const { list, onScroll, visible: showReturn, goUp } = useChartReturn<Entry>(JSON.stringify([type, period, accountIds, categoryIds, search.order, pinned]), pinned ? null : chartSize + 48);

  const [chartHeight, setChartHeight] = useState(0);
  const [rowHeight, setRowHeight] = useState(0);
  // Leave half the 8 pt gap above the input visible below the tabs.
  const anchor = chartHeight && rowHeight ? chartHeight + rowHeight + 4 : 0;
  const aligned = useRef(false);
  const reduceMotion = useReducedMotion();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios' || !search.open) return;
    const show = Keyboard.addListener('keyboardWillShow', event => setKeyboardHeight(event.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); setKeyboardHeight(0); };
  }, [search.open]);

  // Align once per opening. The input then scrolls with the other filters.
  useLayoutEffect(() => {
    if (pinned) { aligned.current = false; return; }
    if (search.open) {
      if (!aligned.current && viewport && anchor && list.current) {
        aligned.current = true;
        list.current.scrollToOffset({ offset: anchor, animated: !reduceMotion });
      }
    } else {
      if (aligned.current && !search.dragged) goUp();
      aligned.current = false;
    }
  }, [pinned, anchor, viewport, list, reduceMotion, search.open, search.dragged, goUp]);

  function resetSearch() {
    search.reset();
    if (pinned || !search.open) goUp();
  }

  function changePeriod(direction: -1 | 1) {
    setPeriod((current) => shiftPeriod(current, direction));
  }

  const dashboardHeader = (
    <View style={styles.header}>
      <View onLayout={event => setChartHeight(event.nativeEvent.layout.height)}>
      <View
        style={styles.period}
        onLayout={({ nativeEvent }) => reportHomeChartRowHeight('period', nativeEvent.layout.height)}
      >
        <Pressable
          onPress={() => changePeriod(-1)}
          accessibilityRole="button"
          accessibilityLabel={translations.periods.periodPrevious}
          accessibilityState={{ disabled: !previousAvailable }}
          disabled={!previousAvailable}
          style={[styles.arrow, { opacity: previousAvailable ? 1 : 0.3 }]}
        >
          <Text style={[styles.arrowText, { color: palette.text }]}>‹</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${translations.periods.periodTitle}: ${periodLabel}`}
          hitSlop={{ top: 3, bottom: 3 }}
          onPress={() => setPeriodVisible(true)}
          style={({ pressed }) => [
            styles.periodButton,
            { backgroundColor: palette.card, borderColor: palette.line, opacity: pressed ? 0.75 : 1 },
          ]}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.periodText, { color: palette.text }]}>
            {periodLabel}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => changePeriod(1)}
          accessibilityRole="button"
          accessibilityLabel={translations.periods.periodNext}
          accessibilityState={{ disabled: !nextAvailable }}
          disabled={!nextAvailable}
          style={[styles.arrow, { opacity: nextAvailable ? 1 : 0.3 }]}
        >
          <Text style={[styles.arrowText, { color: palette.text }]}>›</Text>
        </Pressable>
      </View>
      <View style={[styles.chartPanel, { height: chartSize }]}>
        <View style={styles.groupSummaryAction}><GroupSummaryButton hasSelectedGroups={hasSelectedGroups} disabled={!hasAvailableGroups} hidden={hideSourcesButton} /></View>
        <CategoryChart
          selectionKey={queryKey}
          size={chartSize}
          available={status === 'ready' && !groupLoading && !conversionIncomplete}
          loading={status === 'loading' || groupLoading || converting}
          totalAmountMinor={totalMinor}
          segments={segments}
          label={type === 'EXPENSE' ? translations.entries.totalExpenses : translations.entries.totalIncome}
          currencyCode={chartCurrencyCode}
          textColor={palette.text}
          mutedColor={palette.muted}
          trackColor={palette.line}
        />

        <View style={[styles.actionAnchor, { left: 0 }]}>
          <EntryTools search={search} vertical />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            type === 'EXPENSE'
              ? translations.entries.addExpense
              : translations.entries.addIncome
          }
          onPress={() => {
            setEditingEntry(null);
            setInitialEntryDate(initialEntryDateForPeriod(period));
            setCreateVisible(true);
          }}
          style={[
            styles.actionAnchor,
            styles.addButton,
            { backgroundColor: palette.accent },
          ]}
        >
          <Text
            style={[
              styles.addText,
              { color: palette.background },
            ]}
          >
            ＋
          </Text>
        </Pressable>
      </View>
      </View>
      <SearchCollapse open={search.open}>
      <HomeFilters
        onFilterHeight={setRowHeight}
        searchField={pinned
          ? (search.open ? <View style={{ height: fieldHeight }} /> : null)
          : <EntrySearchField search={search} />}
        searchLabels={search.labels}
        resetSearch={search.active ? resetSearch : undefined}
        accountIds={summary.accountIds} categoryIds={summary.categoryIds}
        onAccountsChange={setAccountIds} onCategoriesChange={setCategoryIds}
        accountOptions={accounts.filter((account) => account.filterAvailable !== false).map(accountFilterOption)}
        categoryOptions={categories.map((category) => ({
          id: category.syncId,
          iconKey: category.iconKey, iconColor: category.iconColor,
          name: getCategoryName(category, language),
        }))}
        palette={palette} />
      </SearchCollapse>
      {groupFailed && <InfoMessage tone={offline ? 'info' : 'error'}>{translations.groups.summaryUnavailable}</InfoMessage>}
    </View>
  );

  return (
    <ScreenBackground>
      <SafeAreaView
        edges={['top', 'left', 'right']}
        style={{ backgroundColor: header }}
      >
        <View
          style={[styles.tabs, { borderBottomColor: colors.border }]}
          onLayout={({ nativeEvent }) => reportHomeChartRowHeight('tabs', nativeEvent.layout.height)}
        >
          <MenuButton />

          <ScreenTabs<EntryType>
            style={{ borderBottomColor: 'transparent' }}
            options={[
              {
                value: 'EXPENSE',
                label: translations.entries.expenses,
              },
              {
                value: 'INCOME',
                label: translations.entries.income,
              },
            ]}
            value={type}
            onChange={(value) => {
              setType(value);
              setCategoryIds([]);
            }}
          />
          <View style={{ width: 48 }}>{inboxCount > 0 && <GroupInvitationsButton />}</View>
        </View>
      </SafeAreaView>
      <SafeAreaView edges={['left', 'right']} style={styles.screen}>
        <View style={styles.screen} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
        {pinned && (
          <PinnedPanel>
            <View style={{ paddingHorizontal: styles.content.paddingHorizontal, paddingBottom: styles.content.gap }}>
              {dashboardHeader}
            </View>
          </PinnedPanel>
        )}
        <FlatList
          style={pinned ? styles.screen : undefined}
          ref={list}
          onScrollBeginDrag={search.collapse}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={false}
          onScroll={event => {
            onScroll(event);
            if (search.dragged && event.nativeEvent.contentOffset.y <= 0) search.setDragged(false);
          }}
          scrollEventThrottle={32}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          data={visibleEntries}
          onEndReached={() => { void loadMore(); }}
          onEndReachedThreshold={0.5}
          keyExtractor={(entry) => entry.syncId}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 72 },
            !pinned && (search.open || search.dragged) && {
              minHeight: viewport + anchor,
              paddingBottom: Math.max(insets.bottom + 72, keyboardHeight + 12),
            }]}
          ListHeaderComponent={pinned ? undefined : dashboardHeader}
          ListEmptyComponent={
            status === 'loading' ? undefined : (
              <InfoMessage tone={status === 'error' ? 'error' : 'info'}>
                {status === 'error'
                  ? translations.entries.loadEntriesError
                  : search.query ? translations.filters.noMatches : translations.periods.noEntriesInPeriod}
              </InfoMessage>
            )
          }
          renderItem={({ item, index }) => {
            const account = accountsById.get(
              item.accountSyncId,
            );

            if (!account) {
              return null;
            }

            const category = categoriesById.get(item.categorySyncId);

            return (
              <EntryCard
                onLayout={index === 0 ? markStartupLayout : undefined}
                authorId={item.createdByUserId}
                authorName={item.createdByUsername}
                title={item.title}
                accountName={account.name}
                iconKey={account.iconKey}
                iconColor={account.iconColor}
                categoryIconKey={category?.iconKey ?? getOtherCategoryIconKey(item.type)}
                categoryIconColor={category?.iconColor ?? null}
                categoryName={
                  category
                    ? getCategoryName(category, language)
                    : translations.categories.entryCategory
                }
                amount={formatEntryAmount(
                  item.amountMinor,
                  account.currencyCode,
                )}
                currencyCode={account.currencyCode}
                currencySymbol={getCurrencySymbol(account.currencyCode)}
                income={item.type === 'INCOME'}
                accessibilityLabel={
                  translations.entries.openEntry(item.title)
                }
                onPress={personalOnly || summary.personalIds.has(item.syncId) || item.sharedScope || item.retained ? () => {
                  if (status !== 'ready') {
                    return;
                  }
                  setSharedEntry(item.sharedScope && { ...item.sharedScope, account });
                  setEditingEntry(item);
                  setCreateVisible(true);
                } : undefined}
              />
            );
          }
        } />
        {pinned && search.open && (
          <View onLayout={event => setFieldHeight(event.nativeEvent.layout.height)}
            style={{ position: 'absolute', left: styles.content.paddingHorizontal, right: styles.content.paddingHorizontal,
              top: searchTop(chartHeight + rowHeight, viewport, keyboardHeight, fieldHeight), zIndex: 2 }}>
            <EntrySearchField search={search} />
          </View>
        )}
        </View>
        {showReturn && (pinned ? !keyboardHeight : !search.open) && visibleEntries.length > 0 &&
          <ChartReturnButton pinned={pinned} onPress={goUp} />}
        {!visibleEntries.length && <StartupEmptyLayout onLayout={markStartupLayout} />}
      </SafeAreaView>

      <PeriodSelector
        visible={periodVisible}
        value={period}
        type={type}
        onApply={(nextPeriod) => {
          setPeriod(nextPeriod);
          setPeriodVisible(false);
        }}
        onCancel={() => setPeriodVisible(false)}
      />

      <FormScreen visible={firstAccountVisible} onBack={() => setFirstAccountVisible(false)}>
        {firstAccountVisible && <AccountForm
          onSaved={() => setFirstAccountVisible(false)} onCancel={() => setFirstAccountVisible(false)} />}
      </FormScreen>
      <FormScreen
        visible={createVisible}
        onBack={() => { if (!entrySaving.current) setCreateVisible(false); }}
      >
        {createVisible && (
          <SafeAreaProvider
            style={{
              flex: 1,
              backgroundColor: palette.background,
            }}
          >
            <EntryForm
              type={editingEntry?.type ?? type}
              entry={editingEntry ?? undefined}
              shared={editingEntry ? sharedEntry : undefined}
              onSavingChange={(value) => { entrySaving.current = value; }}
              initialDate={editingEntry ? undefined : initialEntryDate}
              onSaved={() => setCreateVisible(false)}
              onCancel={() => setCreateVisible(false)}
            />
          </SafeAreaProvider>
        )}
      </FormScreen>

    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tabs: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  content: {
    paddingHorizontal: 20,
    gap: 10
  },
  chartPanel: {
    alignItems: 'center',
    position: 'relative',
    marginTop: HOME_CHART_TOP_GAP,
    marginBottom: 0
  },
  groupSummaryAction: { position: 'absolute', top: 0, left: 0, zIndex: 1 },
  actionAnchor: {
    position: 'absolute',
    bottom: '11%',
    transform: [{ translateY: 24 }],
  },
  addButton: {
    right: 0,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { fontSize: 30, lineHeight: 36 },
  header: { paddingBottom: 2 },
  period: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 0 },
  periodButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodText: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 32 },
  
  currency: { fontSize: 16 },
});
