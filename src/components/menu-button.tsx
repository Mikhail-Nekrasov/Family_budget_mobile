import { ThemedGlassView } from '@/components/themed-glass-view';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useNavigation } from 'expo-router';
import { DrawerActions } from 'expo-router/react-navigation';
import { Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export function MenuButton() {
  const colors = useThemeColors();
  const { translations } = useLanguage();
  const navigation = useNavigation();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={translations.navigation.mainMenu}
      onPress={() => navigation.dispatch(DrawerActions.toggleDrawer())}
      style={({ pressed }) => [styles.container, pressed && { opacity: 0.75 }]}
    >
      <ThemedGlassView pointerEvents="none" glassEffectStyle="regular" style={styles.glass} />
      <Svg width={24} height={24} viewBox="0 0 24 24" accessible={false}>
        <Path d="M4 7h16M4 12h12M4 17h16" fill="none" stroke={colors.textPrimary} strokeWidth={2} strokeLinecap="round" />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glass: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
  },
});
