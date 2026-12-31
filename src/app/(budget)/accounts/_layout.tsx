import { View } from 'react-native';
import { useHeaderColor, useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';

import { AccountOverviewButton } from '@/components/accounts/account-overview-button';
import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'index',
};

export default function AccountsLayout() {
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
          title: translations.navigation.accounts,
          headerLeft: () => <MenuButton />,
          headerRight: () => <AccountOverviewButton />,
          unstable_headerRightItems: () => [
            {
              type: 'custom',
              element: <AccountOverviewButton />,
              hidesSharedBackground: true,
            },
          ],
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
        name="transfer-history"
        options={{
          title: translations.transfers.transferHistory,
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <Stack.Screen
        name="overview"
        options={{
          title: translations.accounts.accountOverview,
          headerTransparent: true,
          ...(header === colors.background ? {} : {
            headerBackground: () => <View style={{ flex: 1, backgroundColor: header }} />,
          }),
          headerShadowVisible: true,
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
    </Stack>
  );
}