import { useDisplayPreferences } from '@/components/display-preferences';
import { useColorScheme } from 'react-native';

import { themeColors, type ThemeColors } from '@/constants/theme';

export function useThemeColors(): ThemeColors {
  return themeColors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

export function useHeaderColor() {
  const { settings } = useDisplayPreferences();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  if (!settings.plainBackground) return themeColors[scheme].background;
  return scheme === 'dark' ? '#1C222D' : '#E9EBEF';
}
