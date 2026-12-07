import { FormScreen } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { FormHeader } from '@/components/form-header';
import { ScreenBackground } from '@/components/screen-background';
import { CURRENCY_CODES, CURRENCY_SYMBOLS, type CurrencyCode } from '@/constants/currencies';
import { useLanguage } from '@/hooks/use-language';

type Props = {
  label: string;
  currency: CurrencyCode | null;
  onCurrencyChange: (currency: CurrencyCode) => void;
};

export function CurrencyPickerButton({ label, currency, onCurrencyChange }: Props) {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const [visible, setVisible] = useState(false);

  return (
    <>
      <AppButton
        title={`${label}: ${currency ? `${currency} · ${CURRENCY_SYMBOLS[currency]}` : translations.common.loading}`}
        keepTitleCentered
        rightIcon="dropdown"
        nativeGlass
        onPress={() => setVisible(true)}
      />
      <FormScreen
        visible={visible}
        onBack={() => setVisible(false)}
      >
        {visible && (
          <SafeAreaProvider style={[styles.screen, { backgroundColor: colors.background }]}>
            <ScreenBackground>
              <FormHeader title={label} onBack={() => setVisible(false)} disabled={false} />
              <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
                <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                  {CURRENCY_CODES.map((code) => (
                    <Pressable
                      key={code}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: currency === code }}
                      onPress={() => {
                        onCurrencyChange(code);
                        setVisible(false);
                      }}
                      style={({ pressed }) => [
                        styles.option,
                        {
                          backgroundColor: colors.surface,
                          borderColor: currency === code ? colors.accent : colors.border,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.label, { color: colors.textPrimary }]}>{code} · {CURRENCY_SYMBOLS[code]}</Text>
                      <Text style={{ color: colors.accent }}>{currency === code ? '✓' : ''}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <View style={styles.actions}>
                  <AppButton
                    title={translations.common.cancel}
                    keepTitleCentered
                    rightIcon="cancel"
                    nativeGlass
                    onPress={() => setVisible(false)}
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
  screen: { flex: 1 },
  content: { padding: 20, gap: 12 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    padding: 16,
    borderWidth: 1,
    borderRadius: 16,
  },
  label: { fontSize: 16 },
  actions: { padding: 20, gap: 12 },
});
