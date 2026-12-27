import { Stack } from 'expo-router';
import { GroupInvitationsButton } from '@/components/groups/group-invitations-button';
import { MenuButton } from '@/components/menu-button';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export const unstable_settings = { initialRouteName: 'index' };

export default function GroupsLayout() {
  const { translations } = useLanguage();
  const colors = useThemeColors();

  return (
    <Stack screenOptions={{
      headerTintColor: colors.textPrimary,
      headerStyle: { backgroundColor: colors.background },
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
      <Stack.Screen name="[id]" options={({ route }) => {
        const name = (route.params as { name?: string } | undefined)?.name;
        const title = name ?? translations.groups.title;
        if ((route.params as { fromInvite?: string } | undefined)?.fromInvite !== '1') return { title };
        return {
          title,
          headerBackVisible: false,
          headerLeft: () => <MenuButton />,
          unstable_headerLeftItems: () => [
            { type: 'custom' as const, element: <MenuButton />, hidesSharedBackground: true },
          ],
        };
      }} />
    </Stack>
  );
}
