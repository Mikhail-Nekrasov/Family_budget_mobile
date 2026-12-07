import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { RefreshControl, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GroupCard } from '@/components/groups/group-card';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function GroupInvitationsScreen() {
  const { invitations, refresh, loading, failed } = useGroupDirectory();
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const router = useRouter();
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 4 }} showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => { void refresh(); }} />}>
          {invitations.map((invitation) => (
            <GroupCard key={invitation.id} name={invitation.groupName} members={[invitation.invitedByUsername]}
              onPress={() => router.push({ pathname: '/groups/invitations/[invitationId]', params: { invitationId: String(invitation.id) } })} />
          ))}
          {!invitations.length && !loading && !failed && <Text style={{ color: colors.textSecondary }}>{translations.groups.noInvitations}</Text>}
        </ScrollView>
        {failed && <Text accessibilityRole="alert" style={{ color: colors.danger, padding: 20 }}>{translations.groups.invitationLoadError}</Text>}
      </SafeAreaView>
    </ScreenBackground>
  );
}
