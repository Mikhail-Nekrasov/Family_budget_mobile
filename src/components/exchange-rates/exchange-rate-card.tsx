import { useThemeColors } from '@/hooks/use-theme-colors';
import { StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/hooks/use-language';
import type { RateListRow } from '@/models/exchange-rate-list';
import { formatExchangeRate, getCurrencySymbol } from '@/utils/format-money';

type Props = {
  onLayout?: () => void;
  row: RateListRow;
  baseCurrency: string;
};

export function ExchangeRateCard({ row, baseCurrency, onLayout }: Props) {
  const { translations, locale } = useLanguage();
  const colors = useThemeColors();

  const muted = colors.textSecondary;
  const formatDate = (value: string) => new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(new Date(`${value}T12:00:00`));
  const dates = [...new Set([row.sourceDate, row.targetDate]
    .filter((value): value is string => value !== null))];

  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      onLayout={onLayout}
    >
      <View style={styles.main}>
        <Text style={[styles.currency, { color: colors.textPrimary }]}>
          {row.currencyCode} · {getCurrencySymbol(row.currencyCode)}
        </Text>
        <Text style={[styles.rate, { color: colors.textPrimary }]}>
          {row.rate === null
            ? translations.exchangeRates.ratesUnavailable
            : formatExchangeRate(row.rate, baseCurrency, row.currencyCode, locale)}
        </Text>
      </View>
      <View style={styles.metadata}>
        {row.rate !== null && dates.length === 1 && (
          <Text style={[styles.details, { color: muted }]}>
            {translations.exchangeRates.ratesQuoteDate}: {formatDate(dates[0])}
          </Text>
        )}
        {row.rate !== null && dates.length > 1 && row.sourceDate && row.targetDate && (
          <Text style={[styles.details, { color: muted }]}>
            {translations.exchangeRates.ratesQuoteDate}: {baseCurrency} {formatDate(row.sourceDate)} · {row.currencyCode} {formatDate(row.targetDate)}
          </Text>
        )}
        {row.rate !== null && row.fetchedAt && (
          <Text style={[styles.details, { color: muted }]}>
            {translations.exchangeRates.ratesFetchedAt}: {new Intl.DateTimeFormat(locale, {
              day: '2-digit', month: '2-digit', year: 'numeric',
              hour: '2-digit', minute: '2-digit',
            }).format(new Date(row.fetchedAt))}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  main: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  metadata: {
    flex: 1,
    minWidth: 0,
    gap: 6,
    alignItems: 'flex-end',
  },
  currency: {
    fontSize: 15,
    fontWeight: '600',
  },
  rate: {
    fontSize: 20,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  details: {
    fontSize: 12,
    textAlign: 'right',
  },
});
