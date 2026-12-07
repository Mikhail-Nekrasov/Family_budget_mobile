import { useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';
import { } from 'react-native';

import { AccountOverviewButton } from '@/components/accounts/account-overview-button';
import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'accounts',
};

export default function AccountsLayout() {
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
        name="accounts"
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
          headerShadowVisible: true,
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
    </Stack>
  );
}