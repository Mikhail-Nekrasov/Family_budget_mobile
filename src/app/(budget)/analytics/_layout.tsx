import { useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';
import { } from 'react-native';

import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'overview',
};

export default function AnalyticsLayout() {
  const { translations } = useLanguage();
  const colors = useThemeColors();

  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.textPrimary,
        headerStyle: {
          backgroundColor: colors.background,
        },
      }}
    >
      <Stack.Screen
        name="overview"
        options={{
          title: translations.navigation.analytics,
          headerLeft: () => <MenuButton />,
          unstable_headerLeftItems: () => [
            {
              type: 'custom',
              element: <MenuButton />,
              hidesSharedBackground: true,
            },
          ],
        }}
      />
      <Stack.Screen name="entries" options={{ headerBackButtonDisplayMode: 'minimal' }} />
    </Stack>
  );
}