import { FormHeader } from '@/components/form-header';
import { ScreenBackground } from '@/components/screen-background';
import { FormScreen } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { useLanguage } from '@/hooks/use-language';
import { calculatorAmount, calculatorDisplay, createCalculator, pressCalculatorKey, type CalculatorKey } from '@/utils/entry-calculator';
import { currencyFractionDigits } from '@/utils/money';

const KEYS = [
  ['back', 'clear', 'percent', '/'],
  ['1', '2', '3', '*'],
  ['4', '5', '6', '-'],
  ['7', '8', '9', '+'],
  ['sign', '0', 'decimal', 'equals'],
] as const satisfies readonly (readonly CalculatorKey[])[];

type Props = {
  visible: boolean;
  amount: string;
  currencyCode: string;
  onUse: (amount: string) => void;
  onClose: () => void;
};

export function EntryCalculator(props: Props) {
  const colors = useThemeColors();
  const background = colors.background;

  return (
    <FormScreen
      visible={props.visible}
      onBack={props.onClose}
    >
      {props.visible && (
        <SafeAreaProvider style={[styles.screen, { backgroundColor: background }]}>
          <CalculatorScreen {...props} />
        </SafeAreaProvider>
      )}
    </FormScreen>
  );
}

function CalculatorScreen({ amount, currencyCode, onUse, onClose }: Props) {
  const { translations, locale } = useLanguage();
  const colors = useThemeColors();
  const [state, setState] = useState(() => createCalculator(amount));
  const decimal = new Intl.NumberFormat(locale).format(1.1).replace(/[0-9]/g, '');
  const display = calculatorDisplay(state, decimal);
  const result = calculatorAmount(state, currencyFractionDigits(currencyCode));
  const labels: Partial<Record<CalculatorKey, string>> = {
    back: '⌫', clear: state.error || state.replace || state.input === '0' ? 'AC' : 'C',
    percent: '%', '/': '÷', '*': '×', '-': '−', sign: '+/−', decimal, equals: '=',
  };
  const accessibilityLabels: Partial<Record<CalculatorKey, string>> = {
    back: translations.calculator.calculatorBackspace,
    clear: translations.calculator.calculatorClear,
    sign: translations.calculator.calculatorChangeSign,
  };

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        <FormHeader title={translations.calculator.calculator} onBack={onClose} disabled={false} />
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <AppButton
            title={translations.calculator.calculatorUseAmount}
            rightIcon="check"
            keepTitleCentered
            nativeGlass
            disabled={result === null}
            onPress={() => { if (result !== null) onUse(result.replace('.', decimal)); }}
          />
          <View style={styles.aboveDisplay} />
          <View style={[styles.display, { backgroundColor: colors.surface }]}>
            <Text
              accessibilityElementsHidden={!display.completed}
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.expression, { color: colors.textSecondary }]}
            >
              {display.completed}
            </Text>
            <Text
              accessibilityLiveRegion="polite"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.result, { color: state.error ? colors.textSecondary : colors.textPrimary }]}
            >
              {state.error ? translations.calculator.calculatorInvalid : display.current}
            </Text>
          </View>
          <View style={styles.belowDisplay} />
          <View style={styles.keypad}>
            {KEYS.map((row, index) => (
              <View key={index} style={styles.row}>
                {row.map((key, column) => (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityLabel={accessibilityLabels[key] ?? labels[key] ?? key}
                    onPress={() => setState((current) => pressCalculatorKey(current, key))}
                    style={({ pressed }) => [
                      styles.key,
                      {
                        backgroundColor: column === 3 ? colors.calculatorAction : colors.calculatorKey,
                        borderColor: colors.border,
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.keyText, { color: column === 3 ? colors.accent : colors.textPrimary }]}>
                      {labels[key] ?? key}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  aboveDisplay: { flexGrow: 2, minHeight: 16 },
  display: { height: 110, justifyContent: 'center', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, gap: 4 },
  belowDisplay: { flexGrow: 1, minHeight: 16 },
  keypad: { gap: 8 },
  expression: { height: 24, textAlign: 'right', fontSize: 19, fontVariant: ['tabular-nums'] },
  result: { height: 54, textAlign: 'right', fontSize: 42, fontWeight: '600', fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', gap: 8 },
  key: {
    flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  keyText: { fontSize: 23, fontWeight: '500' },
});
