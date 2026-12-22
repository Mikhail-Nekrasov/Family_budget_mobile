import { FormScreen } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { AppCalendar } from '@/components/calendar/app-calendar';
import { CurrencyPickerButton } from '@/components/currency-picker-button';
import { ScreenBackground } from '@/components/screen-background';
import { ScreenTabs } from '@/components/screen-tabs';
import type { CurrencyCode } from '@/constants/currencies';
import { useLanguage } from '@/hooks/use-language';
import { formatCalendarDate } from '@/utils/calendar-date';

type Props = {
  currency: CurrencyCode | null;
  onCurrencyChange: (currency: CurrencyCode) => void;
  date: Date;
  historical: boolean;
  onDateChange: (date: Date) => void;
  onHistoricalChange: (historical: boolean) => void;
};

export function RateFilters({
  currency, onCurrencyChange, date, historical, onDateChange, onHistoricalChange,
}: Props) {
  const { translations, locale } = useLanguage();
  const colors = useThemeColors();
  const [dateVisible, setDateVisible] = useState(false);
  const [draft, setDraft] = useState(date);
  const dateLabel = formatCalendarDate(date, locale);

  return (
    <>
      <ScreenTabs
        style={styles.tabs}
        options={[
          { value: 'current', label: translations.exchangeRates.ratesCurrent },
          { value: 'historical', label: translations.exchangeRates.ratesHistorical },
        ]}
        value={historical ? 'historical' : 'current'}
        onChange={(value) => onHistoricalChange(value === 'historical')}
      />
      <CurrencyPickerButton
        label={translations.exchangeRates.ratesBaseCurrency}
        currency={currency}
        onCurrencyChange={onCurrencyChange}
      />
      {historical && (
        <AppButton
          title={`${translations.entries.entryDate}: ${dateLabel}`}
          keepTitleCentered
          rightIcon="calendar"
          nativeGlass
          onPress={() => {
            setDraft(new Date(date.getTime()));
            setDateVisible(true);
          }}
        />
      )}
      <FormScreen
        visible={dateVisible}
        onBack={() => setDateVisible(false)}
      >
        {dateVisible && (
          <SafeAreaProvider style={[styles.screen, { backgroundColor: colors.background }]}>
            <ScreenBackground>
              <SafeAreaView style={styles.screen}>
                <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    {translations.entries.entryDate}
                  </Text>
                  <AppCalendar value={draft} onChange={setDraft} />
                </ScrollView>
                <View style={styles.actions}>
                  <AppButton
                    title={translations.common.select}
                    variant="primary"
                    keepTitleCentered
                    rightIcon="check"
                    nativeGlass
                    onPress={() => {
                      onDateChange(new Date(draft.getTime()));
                      setDateVisible(false);
                    }}
                  />
                  <AppButton
                    title={translations.common.cancel}
                    keepTitleCentered
                    rightIcon="cancel"
                    nativeGlass
                    onPress={() => setDateVisible(false)}
                  />
                </View>
              </SafeAreaView>
            </ScreenBackground>
          </SafeAreaProvider>
        )}
      </FormScreen>
    </>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 0, flexBasis: 'auto' },
  screen: {
    flex: 1,
  },
  content: {
    padding: 20,
    gap: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginBottom: 8,
  },
  actions: {
    padding: 20,
    gap: 12,
  },
});
