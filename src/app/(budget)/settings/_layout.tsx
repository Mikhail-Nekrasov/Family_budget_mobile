import { useHeaderColor, useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';

import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'index',
};

export default function SettingsLayout() {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const header = useHeaderColor();

  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.textPrimary,
        headerStyle: {
          backgroundColor: header,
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
      <Stack.Screen name="appearance" options={{ title: translations.settings.appearance, headerBackButtonDisplayMode: 'minimal' }} />
      <Stack.Screen name="sector-order" options={{ title: translations.settings.sectorOrder, headerBackButtonDisplayMode: 'minimal' }} />
      <Stack.Screen name="data" options={{ headerShown: false }} />
      <Stack.Screen name="account" options={{ headerShown:false, gestureEnabled:false }} />
      <Stack.Screen name="assign-owner" options={{ headerShown: false }} />
    </Stack>
  );
}