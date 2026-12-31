import { useHeaderColor, useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';
import { } from 'react-native';

import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'rates',
};

export default function ExchangeRatesLayout() {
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
        name="rates"
        options={{
          title: translations.navigation.exchangeRates,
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
    </Stack>
  );
}