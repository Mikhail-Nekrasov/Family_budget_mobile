import { useDisplayPreferences } from '@/components/display-preferences';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { PropsWithChildren } from 'react';
import {
  Image,
  StyleSheet,
  View,
  useColorScheme,
} from 'react-native';

export function ScreenBackground({
  children,
}: PropsWithChildren) {
  const { settings: { plainBackground } } = useDisplayPreferences();
  const dark = useColorScheme() === 'dark';
  const colors = useThemeColors();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
        },
      ]}
    >
      {!plainBackground && <Image
        source={
          dark
            ? require('../../assets/images/bears-background-dark.png')
            : require('../../assets/images/bears-background.png')
        }
        style={styles.image}
        resizeMode="cover"
        accessible={false}
        pointerEvents="none"
      />}

      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  image: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
});