import { ThemedGlassView } from '@/components/themed-glass-view';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { DrawerToggleButton } from 'expo-router/drawer';
import {
  StyleSheet,
  View,
} from 'react-native';

export function MenuButton() {
  const colors = useThemeColors();

  return (
    <View style={styles.container}>
      <ThemedGlassView
        glassEffectStyle="regular"
        style={styles.glass}
      >
        <DrawerToggleButton
          tintColor={colors.textPrimary}
        />
      </ThemedGlassView>
    </View>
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
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});