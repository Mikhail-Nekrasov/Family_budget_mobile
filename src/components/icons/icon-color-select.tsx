import { PickerCaption } from '@/components/picker-caption';
import { FormScreen } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { ScreenBackground } from '@/components/screen-background';
import {
  ACCOUNT_ICON_COLOR_ROWS,
  ICON_COLOR_ROWS,
  GROUP_ICON_COLOR_ROWS,
  QUICK_GROUP_ICON_COLORS,
  QUICK_ACCOUNT_ICON_COLORS,
  QUICK_ICON_COLORS,
  iconForeground,
} from '@/constants/icon-colors';
import { useLanguage } from '@/hooks/use-language';

type Props = {
  palette: 'account' | 'category' | 'group';
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
};

export function IconColorSelect({ palette, value, onChange, disabled = false }: Props) {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const background = colors.background;
  const text = colors.textPrimary;
  const accent = colors.accent;
  const [expanded, setExpanded] = useState(false);
  const [pending, setPending] = useState(value);
  const palettes = {
    account: { rows: ACCOUNT_ICON_COLOR_ROWS, quick: QUICK_ACCOUNT_ICON_COLORS },
    category: { rows: ICON_COLOR_ROWS, quick: QUICK_ICON_COLORS },
    group: { rows: GROUP_ICON_COLOR_ROWS, quick: QUICK_GROUP_ICON_COLORS },
  };
  const { rows, quick: defaults } = palettes[palette];
  const quick: string[] = [...defaults];
  if (value !== null && !quick.includes(value)) quick[3] = value;

  function swatch(color: string | null, inPicker = false) {
    const selected = color === (inPicker ? pending : value);
    return (
      <Pressable
        key={color ?? 'none'}
        accessibilityRole="radio"
        accessibilityLabel={color ? `${translations.icons.iconColor}: ${color}` : translations.icons.noIconColor}
        accessibilityState={{ checked: selected, disabled }}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          if (inPicker) setPending(color); else onChange(color);
        }}
        style={({ pressed }) => [styles.cell, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}
      >
        <View style={[styles.ring, { borderColor: selected ? accent : 'transparent' }]}>
          <View style={[
            styles.color,
            color
              ? { backgroundColor: color }
              : { borderWidth: 1, borderColor: text },
          ]}>
            {color === null ? (
              <Text style={{ color: text, fontSize: 18 }}>∅</Text>
            ) : selected ? (
              <Text style={{ color: iconForeground(color), fontWeight: '600' }}>✓</Text>
            ) : null}
          </View>
        </View>
      </Pressable>
    );
  }

  return (
    <>
      <Text style={[styles.label, { color: text }]}>{translations.icons.iconColor}</Text>
      <View style={styles.row}>
        {quick.map((color) => swatch(color))}
        {swatch(null)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={translations.icons.moreColors}
          disabled={disabled}
          onPress={() => {
            Keyboard.dismiss();
            setPending(value);
            setExpanded(true);
          }}
          style={({ pressed }) => [styles.cell, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}
        >
          <View style={[styles.more, { borderColor: accent }]}>
            <Text style={{ color: accent }}>…</Text>
          </View>
        </Pressable>
      </View>
      <FormScreen visible={expanded} onBack={() => setExpanded(false)}>
        {expanded && (
          <SafeAreaProvider style={[styles.screen, { backgroundColor: background }]}>
            <ScreenBackground>
              <SafeAreaView style={styles.screen}>
                <PickerCaption variant="title" inset>{translations.icons.iconColor}</PickerCaption>
                <ScrollView style={styles.screen} contentContainerStyle={styles.palette}>
                  {rows.map((row) => (
                    <View key={row[0]} style={styles.paletteRow}>
                      {row.map((color) => swatch(color, true))}
                    </View>
                  ))}
                </ScrollView>
                <View style={styles.actions}>
                  <AppButton
                  title={translations.common.select}
                  keepTitleCentered
                  rightIcon="check"
                  nativeGlass
                  disabled={disabled}
                  onPress={() => { onChange(pending); setExpanded(false); }}
                />
                  <AppButton
                    title={translations.common.cancel}
                    keepTitleCentered
                    rightIcon="cancel"
                    nativeGlass
                    onPress={() => setExpanded(false)}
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
  label: { fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row' },
  cell: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  color: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  more: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  palette: { flexGrow: 1, paddingHorizontal: 20, paddingVertical: 8 },
  paletteRow: { flex: 1, flexDirection: 'row', minHeight: 48 },
  actions: { padding: 20, gap: 12 },
});
