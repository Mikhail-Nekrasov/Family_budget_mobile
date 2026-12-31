import { AppSwitch } from '@/components/app-switch';
import { useDisplayPreferences } from '@/components/display-preferences';
import { InfoMessage } from '@/components/info-message';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { DisplayKey } from '@/utils/display-settings';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function AppearanceScreen() {
  const { translations: { settings: labels } } = useLanguage();
  const colors = useThemeColors();
  const display = useDisplayPreferences();
  const router = useRouter();
  const card = { backgroundColor: colors.surface, borderColor: colors.border };
  const label = { color: colors.textPrimary };
  function toggle(key: DisplayKey) {
    return (
      <View style={[styles.row, card, { flexDirection: 'column', justifyContent: 'center', alignItems: 'stretch' }]}>
        <AppSwitch formLabel label={labels[key]} value={display.settings[key]}
          onValueChange={value => display.change(key, value)} />
      </View>
    );
  }
  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
        <ScrollView contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}
          contentContainerStyle={{ padding: 20, gap: 12 }}>
          <Text accessibilityRole="header" style={[styles.heading, label]}>{labels.appearanceStyle}</Text>
          {toggle('plainBackground')}
          <Text accessibilityRole="header" style={[styles.heading, label, { marginTop: 10 }]}>{labels.appearanceLayout}</Text>
          {toggle('pinHomeChart')}
          {toggle('pinAnalyticsChart')}
          <Pressable accessibilityRole="button" onPress={() => router.push('/settings/sector-order')}
            style={({ pressed }) => [styles.row, card, { opacity: pressed ? 0.75 : 1 }]}>
            <Text style={[styles.label, label]}>{labels.chartSectorOrder}</Text>
            <Text style={{ color: colors.textSecondary, maxWidth: '43%', fontSize: 16, textAlign: 'right' }}>
              {labels[display.settings.sectorOrder].toLowerCase()}
            </Text>
            <Text accessible={false} style={{ color: colors.textSecondary, fontSize: 26 }}>›</Text>
          </Pressable>
          {display.error && <InfoMessage tone="error">{labels[display.error]}</InfoMessage>}
        </ScrollView>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  heading: { alignSelf: 'flex-start', paddingHorizontal: 12,
    paddingVertical: 8, fontWeight: '600', fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56,
    paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1, borderRadius: 16 },
  label: { flex: 1, fontSize: 16, fontWeight: '500' },
});
