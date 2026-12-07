import { GlassView } from 'expo-glass-effect';
import type { ComponentProps } from 'react';
import { useColorScheme } from 'react-native';

export function ThemedGlassView(props: Omit<ComponentProps<typeof GlassView>, 'colorScheme'>) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  return <GlassView {...props} colorScheme={scheme} />;
}
