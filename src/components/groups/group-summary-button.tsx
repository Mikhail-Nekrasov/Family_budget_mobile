import { useOffline } from '@/hooks/use-offline';
import { ThemedGlassView } from '@/components/themed-glass-view';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { DrawerIcon } from '@/components/icons/drawer-icon';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export function GroupSummaryButton({ groupId, hasSelectedGroups = false, onOpenSources, disabled: unavailable = false, hidden = false }: { groupId?: number; hasSelectedGroups?: boolean; onOpenSources?: () => void; disabled?: boolean; hidden?: boolean }) {
  const router = useRouter();
  const offline = useOffline();
  const disabled = unavailable || offline;
  const { translations } = useLanguage();
  const colors = useThemeColors();

  if (hidden) return null;

  return (
    <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
      accessibilityLabel={groupId === undefined ? translations.groups.summarySources : translations.groups.groupAnalytics}
      onPress={() => {
        if (groupId !== undefined) {
          router.navigate({ pathname: '/analytics/overview', params: { fromGroup: String(groupId), launch: String(Date.now()) } });
        } else if (onOpenSources) {
          onOpenSources();
        } else {
          router.push('/summary-sources');
        }
      }}
      style={({ pressed }) => [styles.button, disabled ? { opacity: 0.38 } : pressed && { opacity: 0.75 }]}>
      {isGlassEffectAPIAvailable() && isLiquidGlassAvailable()
        ? <ThemedGlassView pointerEvents="none" glassEffectStyle="regular" style={styles.glass} />
        : <View pointerEvents="none" style={[styles.glass, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]} />}
      {groupId === undefined ? <DrawerIcon name="groups" color={colors.textPrimary} /> : (
        <Svg width={25} height={25} viewBox="0 0 28 28" accessible={false}>
          <Path d="M14 4 A10 10 0 0 1 24 14" stroke={colors.accent} strokeWidth={4} fill="none" />
          <Path d="M24 15 A10 10 0 0 1 9 23" stroke={colors.income} strokeWidth={4} fill="none" />
          <Path d="M7.5 22 A10 10 0 0 1 6 8" stroke={colors.textSecondary} strokeWidth={4} fill="none" />
          <Path d="M6 6 A10 10 0 0 1 13 3" stroke={colors.textPrimary} strokeWidth={4} fill="none" />
        </Svg>
      )}
      {groupId === undefined && !offline && hasSelectedGroups && (
        <Svg width={12} height={12} viewBox="0 0 12 12" style={styles.check} accessible={false}>
          <Path d="m2 6 3 3 5-6" fill="none" stroke={colors.accent} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  glass: { position: 'absolute', width: 44, height: 44, borderRadius: 22 },
  check: { position: 'absolute', bottom: 7, right: 7 },
});
