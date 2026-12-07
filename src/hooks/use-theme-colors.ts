import { useColorScheme } from 'react-native';

import { themeColors, type ThemeColors } from '@/constants/theme';

export function useThemeColors(): ThemeColors {
  return themeColors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
