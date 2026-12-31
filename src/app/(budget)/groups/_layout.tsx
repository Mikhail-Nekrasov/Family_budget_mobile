import { GroupInvitationsButton } from '@/components/groups/group-invitations-button';
import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';
import { useHeaderColor, useThemeColors } from '@/hooks/use-theme-colors';
import { Stack } from 'expo-router';

export const unstable_settings = { anchor: 'index' };

export default function GroupsLayout() {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const header = useHeaderColor();

  return (
    <Stack screenOptions={{
      headerTintColor: colors.textPrimary,
      headerStyle: { backgroundColor: header },
      headerBackButtonDisplayMode: 'minimal',
    }}>
      <Stack.Screen name="index" options={{
        title: translations.groups.title,
        headerLeft: () => <MenuButton />,
        unstable_headerLeftItems: () => [
          { type: 'custom', element: <MenuButton />, hidesSharedBackground: true },
        ],
        headerRight: () => <GroupInvitationsButton />,
        unstable_headerRightItems: () => [
          { type: 'custom', element: <GroupInvitationsButton />, hidesSharedBackground: true },
        ],
      }} />
      <Stack.Screen name="member" options={{ headerShown: false }} />
      <Stack.Screen name="my-accounts" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="assign-owner" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="invite" options={{ headerShown: false }} />
      <Stack.Screen name="new" options={{ headerShown: false }} />
      <Stack.Screen name="[id]" options={({ route }) => ({
        title: (route.params as { name?: string } | undefined)?.name ?? translations.groups.title,
      })} />
    </Stack>
  );
}
