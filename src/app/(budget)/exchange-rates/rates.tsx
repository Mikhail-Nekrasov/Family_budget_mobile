import { useThemeColors } from '@/hooks/use-theme-colors';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { ExchangeRateCard } from '@/components/exchange-rates/exchange-rate-card';
import { RateFilters } from '@/components/exchange-rates/rate-filters';
import { ScreenBackground } from '@/components/screen-background';
import { StartupEmptyLayout, useStartupScreenLayout } from '@/components/startup-layout';
import type { CurrencyCode } from '@/constants/currencies';
import { useExchangeRateList } from '@/hooks/use-exchange-rate-list';
import { useLanguage } from '@/hooks/use-language';
import { usePrimaryCurrencyPreference } from '@/hooks/use-primary-currency-preference';
import { buildRateListRows } from '@/services/exchange-rate-list-service';

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function ExchangeRatesScreen() {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { currency: primaryCurrency, status: preferencesStatus } = usePrimaryCurrencyPreference();
  const [selectedCurrency, setCurrency] = useState<CurrencyCode | null>(null);
  const currency = selectedCurrency ?? primaryCurrency;
  const preferencesFailed = preferencesStatus === 'error';
  const [historical, setHistorical] = useState(false);
  const [date, setDate] = useState(() => new Date(new Date().getFullYear(), 0, 1));
  const { data, loading, failed, online, refresh, refreshing, localReady } = useExchangeRateList(
    historical ? localDateKey(date) : null,
  );
  const rows = useMemo(
    () => {
      if (!localReady || currency === null) return [];
      const rateRows = buildRateListRows(data, currency);
      return loading ? rateRows.filter((row) => row.rate !== null) : rateRows;
    },
    [data, currency, loading, localReady],
  );
  const hasNotices = !online || (!loading && failed) || (preferencesFailed && currency === null);
  const muted = colors.textSecondary;

  const markStartupLayout = useStartupScreenLayout(
    'exchangeRates',
    localReady && preferencesStatus !== 'loading',
  );

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right']} style={styles.screen}>
        <View style={styles.header}>
          <RateFilters
            currency={currency}
            onCurrencyChange={setCurrency}
            historical={historical}
            onHistoricalChange={setHistorical}
            date={date}
            onDateChange={setDate}
          />
          {!historical && (
            <AppButton
              title={translations.exchangeRates.ratesRefresh}
              keepTitleCentered
              rightIcon="refreshClockwise"
              spinIcon
              nativeGlass
              disabled={!online}
              loading={refreshing}
              onPress={refresh}
            />
          )}
        </View>
        <FlatList
          style={styles.screen}
          data={rows}
          keyExtractor={(row) => row.currencyCode}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
          ListHeaderComponent={hasNotices ? (
            <View style={styles.notices}>
              {!online && <Text style={[styles.message, { color: muted }]}>{translations.exchangeRates.ratesOffline}</Text>}
              {!loading && failed && <Text accessibilityRole="alert" style={[styles.message, { color: muted }]}>{translations.exchangeRates.ratesLoadError}</Text>}
              {preferencesFailed && currency === null && (
                <Text style={[styles.message, { color: muted }]}>{translations.settings.loadPreferencesError}</Text>
              )}
            </View>
          ) : undefined}
          renderItem={({ item, index }) => (
            <ExchangeRateCard
              row={item}
              baseCurrency={currency ?? data.baseCurrency}
              onLayout={index === 0 ? markStartupLayout : undefined}
            />
          )}
        />
        {!rows.length && <StartupEmptyLayout onLayout={markStartupLayout} />}
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    gap: 10,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 12,
  },
  notices: { gap: 12 },
  message: {
    fontSize: 14,
  },
});
