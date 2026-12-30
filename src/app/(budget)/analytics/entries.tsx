import { InfoMessage } from '@/components/info-message';
import { parseSummarySelection, type SummarySelection } from '@/services/summary-selection';
import { FormScreen } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { EntryForm, type EntryFormProps } from '@/components/entries/entry-form';
import { EntryCard } from '@/components/entry-card';
import { ScreenBackground } from '@/components/screen-background';
import { useAnalyticsEntries } from '@/hooks/use-analytics-entries';
import { useLanguage } from '@/hooks/use-language';
import type { Entry } from '@/models/entry';
import type { EntryPeriod } from '@/models/entry-period';
import type { EntryType } from '@/models/entry-type';
import { decodeAnalyticsPeriod } from '@/utils/analytics-period';
import { getCategoryName } from '@/utils/category-name';
import { formatEntryPeriod } from '@/utils/entry-period';
import { getCurrencySymbol } from '@/utils/format-money';
import { currencyFractionDigits } from '@/utils/money';

export default function AnalyticsEntriesRoute() {
  const { translations } = useLanguage();
  const { categoryId, period: rawPeriod, accounts: rawAccounts, type, sources } = useLocalSearchParams<{
    categoryId?: string;
    period?: string;
    accounts?: string;
    type?: string;
    sources?: string;
  }>();
  const period = useMemo(() => decodeAnalyticsPeriod(rawPeriod), [rawPeriod]);
  const selection = useMemo(() => parseSummarySelection(sources), [sources]);

  const accountIds = useMemo(() => {
    if (rawAccounts === undefined) return [];
    try {
      const values: unknown = JSON.parse(rawAccounts);
      return Array.isArray(values) && values.every((value) => typeof value === 'string' && value.length > 0)
        ? values as string[]
        : null;
    } catch {
      return null;
    }
  }, [rawAccounts]);

  if (!accountIds || !period || typeof categoryId !== 'string' || !categoryId || (type !== 'INCOME' && type !== 'EXPENSE')) {
    return (
      <ScreenBackground>
        <Stack.Screen options={{ title: translations.navigation.analytics }} />
        <InfoMessage tone="error">{translations.entries.loadEntriesError}</InfoMessage>
      </ScreenBackground>
    );
  }

  return <CategoryEntries categoryId={categoryId} period={period} type={type} accountIds={accountIds} selection={selection} />;
}

function CategoryEntries({ categoryId, period, type, accountIds, selection }: { categoryId: string; period: EntryPeriod; type: EntryType; accountIds: string[]; selection?: SummarySelection }) {
  const { translations, language, locale } = useLanguage();
  const { data, loading, failed, loadMore } = useAnalyticsEntries(type, period, categoryId, accountIds, selection);
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [sharedEntry, setSharedEntry] = useState<EntryFormProps['shared']>();
  const entrySaving = useRef(false);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const background = colors.background;
  const text = colors.textPrimary;
  const category = data.categories.find((item) => item.syncId === categoryId);
  const accounts = useMemo(() => new Map(data.accounts.map(account => [account.syncId, account])), [data.accounts]);
  const entries = useMemo(() => data.entries.filter(entry => accounts.has(entry.accountSyncId)), [accounts, data.entries]);
  const income = type === 'INCOME';
  const name = category ? getCategoryName(category, language) : translations.categories.entryCategory;
  const title = translations.analytics.analyticsEntriesTitle(name, formatEntryPeriod(period, locale, translations.periods.periodAllTime));

  return (
    <ScreenBackground>
      <Stack.Screen options={{ title: income ? translations.entries.income : translations.entries.expenses }} />
      <SafeAreaView edges={['left', 'right']} style={styles.screen}>
        <FlatList
          data={entries}
          onEndReached={() => { void loadMore(); }}
          onEndReachedThreshold={0.5}
          keyExtractor={(entry) => entry.syncId}
          showsVerticalScrollIndicator={false}
          automaticallyAdjustsScrollIndicatorInsets={false}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
          ListHeaderComponent={<Text accessibilityRole="header" style={[styles.title, { color: text }]}>{title}</Text>}
          ListEmptyComponent={loading ? <ActivityIndicator color={text} /> : (
            <InfoMessage tone={failed ? 'error' : 'info'}>
              {failed ? translations.entries.loadEntriesError : translations.periods.noEntriesInPeriod}
            </InfoMessage>
          )}
          renderItem={({ item }) => {
            const account = accounts.get(item.accountSyncId);
            if (!account) return null;
            const digits = currencyFractionDigits(account.currencyCode);
            const amount = new Intl.NumberFormat(locale, {
              minimumFractionDigits: digits,
              maximumFractionDigits: digits,
            }).format(item.amountMinor / 10 ** digits);
            const symbol = getCurrencySymbol(account.currencyCode);
            return (
              <EntryCard
                authorId={item.createdByUserId}
                authorName={item.createdByUsername}
                title={item.title}
                accountName={account.name}
                iconKey={account.iconKey}
                iconColor={account.iconColor}
                categoryIconKey={category?.iconKey ?? (income ? 'otherIncome' : 'otherExpense')}
                categoryIconColor={category?.iconColor ?? null}
                categoryName={name}
                amount={amount}
                currencyCode={account.currencyCode}
                currencySymbol={symbol}
                income={income}
                accessibilityLabel={translations.entries.openEntry(item.title)}
                onPress={data.personalIds.has(item.syncId) || item.sharedScope || item.retained ? () => {
                  setSharedEntry(item.sharedScope && { ...item.sharedScope, account });
                  setEditingEntry(item);
                } : undefined}
              />
            );
          }}
        />
      </SafeAreaView>
      <FormScreen
        visible={editingEntry !== null}
        onBack={() => { if (!entrySaving.current) setEditingEntry(null); }}
      >
        {editingEntry && (
          <SafeAreaProvider style={[styles.screen, { backgroundColor: background }]}>
            <EntryForm
              type={editingEntry.type}
              entry={editingEntry}
              shared={sharedEntry}
              onSavingChange={(value) => { entrySaving.current = value; }}
              onSaved={() => setEditingEntry(null)}
              onCancel={() => setEditingEntry(null)}
            />
          </SafeAreaProvider>
        )}
      </FormScreen>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 20, gap: 8 },
  title: { fontSize: 20, fontWeight: '600', marginBottom: 6 },
});
