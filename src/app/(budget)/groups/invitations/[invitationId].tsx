import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { answerGroupInvitation } from '@/api/api-groups';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function GroupInvitationScreen() {
  const { invitationId } = useLocalSearchParams<{ invitationId: string }>();
  const { invitations, refresh, removeInvitation } = useGroupDirectory();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const { refresh: refreshBudget } = useBudgetSyncStatus();
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const router = useRouter();
  const labels = translations.groups;
  const invitation = invitations.find((item) => String(item.id) === invitationId);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function answer(decision: 'accept' | 'decline') {
    if (!user || needsSignIn || !invitation || pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const group = await withBudgetSession(user.userId, (headers) => answerGroupInvitation(invitation.id, decision, headers));
      removeInvitation(invitation.id);
      refreshBudget();
      if (decision === 'accept') {
        router.dismissTo({ pathname: '/groups', params: {
          joinedGroup: String(group?.id ?? invitation.groupId),
          joinedName: group?.name ?? invitation.groupName, joinedMode: group?.mode ?? 'ACTIVE',
          acceptedInvitation: String(invitation.id),
        } });
      } else {
        router.back();
      }
      void refresh();
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        {invitation ? (
          <>
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.details}>
                <Text style={[styles.title, { color: colors.textPrimary }]}>{invitation.groupName}</Text>
                {!!invitation.groupDescription && <Text style={{ color: colors.textSecondary }}>{invitation.groupDescription}</Text>}
                <Text style={{ color: colors.textSecondary }}>{labels.invitedBy}: {invitation.invitedByUsername}</Text>
              </View>
              {invitation.memberCount !== undefined && (
                <Text style={{ color: colors.textSecondary }}>{labels.memberCount(invitation.memberCount)}</Text>
              )}
            </View>
            <View style={styles.actions}>
              {failed && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{labels.answerError}</Text>}
              <AppButton title={labels.accept} nativeGlass variant="primary" rightIcon="check" disabled={busy}
                onPress={() => { void answer('accept'); }} />
              <AppButton title={labels.decline} nativeGlass disabled={busy}
                onPress={() => { void answer('decline'); }} />
            </View>
          </>
        ) : <Text style={{ color: colors.textSecondary }}>{labels.noInvitations}</Text>}
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20 },
  details: { flex: 1, gap: 8 },
  card: { flexDirection: 'row', alignItems: 'flex-start', padding: 16, gap: 8, borderRadius: 16, borderWidth: 1 },
  title: { fontSize: 17, fontWeight: '600' },
  actions: { marginTop: 'auto', gap: 8 },
});
