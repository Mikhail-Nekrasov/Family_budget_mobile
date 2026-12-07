import { ThemedGlassView } from '@/components/themed-glass-view';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ActionIcon } from '@/components/icons/action-icon';
import { useLanguage } from '@/hooks/use-language';

export function AccountOverviewButton() {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const nativeGlass = isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={translations.accounts.accountOverview}
      onPress={() => router.push('/accounts/overview')}
      style={({ pressed }) => [
        styles.button,
        pressed && styles.pressed,
      ]}
    >
      {nativeGlass ? (
        <ThemedGlassView pointerEvents="none" glassEffectStyle="regular" style={styles.glass} />
      ) : (
        <View pointerEvents="none" style={[styles.glass, { backgroundColor: colors.surface }]} />
      )}
      <ActionIcon name="chest" color={colors.textPrimary} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
  },
  glass: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  pressed: { opacity: 0.75 },
});
