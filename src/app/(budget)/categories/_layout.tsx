import { useHeaderColor, useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';

import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'index',
};

export default function CategoriesLayout() {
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
          title: translations.navigation.categories,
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