import { useOffline } from '@/hooks/use-offline';
import { ThemedGlassView } from '@/components/themed-glass-view';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useGroupDirectory } from '@/components/groups/group-directory';
import { ActionIcon } from '@/components/icons/action-icon';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export function GroupInvitationsButton() {
  const offline = useOffline();
  const { invitations } = useGroupDirectory();
  const router = useRouter();
  const colors = useThemeColors();
  const { translations } = useLanguage();
  if (invitations.length === 0) return null;

  return (
    <Pressable accessibilityRole="button" disabled={offline} accessibilityState={{ disabled: offline }}
      accessibilityLabel={`${translations.groups.invitations} (${invitations.length})`}
      onPress={() => router.push('/group-invitations')}
      style={({ pressed }) => [styles.button, { opacity: offline ? 0.45 : pressed ? 0.75 : 1 }]}>
      {isGlassEffectAPIAvailable() && isLiquidGlassAvailable()
        ? <ThemedGlassView pointerEvents="none" glassEffectStyle="regular" style={styles.glass} />
        : <View pointerEvents="none" style={[styles.glass, { backgroundColor: colors.surface }]} />}
      <ActionIcon name="envelope" color={colors.textPrimary} size={22} />
      <View style={styles.badge}>
        <Text style={styles.badgeCount}>{invitations.length}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  glass: { position: 'absolute', width: 44, height: 44, borderRadius: 22 },
  badge: { position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, borderRadius: 9,
    paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#B32634' },
  badgeCount: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
