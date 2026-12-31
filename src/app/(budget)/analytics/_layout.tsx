import { useHeaderColor, useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';

import { useLanguage } from '@/hooks/use-language';

export const unstable_settings = {
  anchor: 'overview',
};

export default function AnalyticsLayout() {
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
        name="overview"
        options={{
          title: translations.navigation.analytics,
          headerShown: false,
        }}
      />
      <Stack.Screen name="entries" options={({ route }) => {
        const type = (route.params as { type?: string } | undefined)?.type;
        return {
          headerBackButtonDisplayMode: 'minimal' as const,
          title: type === 'INCOME' ? translations.entries.income : translations.entries.expenses,
        };
      }} />
    </Stack>
  );
}
