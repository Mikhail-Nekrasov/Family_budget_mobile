import { useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';

import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'index',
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
        name="index"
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
      <Stack.Screen name="data" options={{ headerShown: false }} />
      <Stack.Screen name="account" options={{ headerShown:false, gestureEnabled:false }} />
      <Stack.Screen name="assign-owner" options={{ headerShown: false }} />
    </Stack>
  );
}