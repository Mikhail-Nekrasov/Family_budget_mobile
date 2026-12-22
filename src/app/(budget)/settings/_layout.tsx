import { useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';
import { } from 'react-native';

import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'settings',
};

export default function SettingsLayout() {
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
        name="settings"
        options={{
          title: translations.navigation.settings,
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

      <Stack.Screen
        name="language"
        options={{
          title: translations.settings.language,
          headerBackButtonDisplayMode: 'minimal',
        }}
      />

      <Stack.Screen
        name="primary-currency"
        options={{
          title: translations.settings.primaryCurrency,
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <Stack.Screen name="account" options={{ headerShown:false, gestureEnabled:false }} />
      <Stack.Screen name="assign-owner" options={{ headerShown: false }} />
    </Stack>
  );
}