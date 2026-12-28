import { usePendingSave } from '@/hooks/use-pending-save';
import { useOffline } from '@/hooks/use-offline';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { useFocusEffect, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { answerGroupInvitation, decideInviteLink, type Group, type GroupInvitation } from '@/api/api-groups';
import { FormHeader } from '@/components/form-header';
import { GroupBadge, GroupCard, Initials } from '@/components/groups/group-card';
import { EMPTY_SHARE_SELECTION, PersonalAccountsPicker } from '@/components/groups/personal-accounts-picker';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function GroupInvitationScreen() {
  const offline = useOffline();
  const { invitations, requests, inboxCount, invalidateInbox, refreshInvitations,
    refresh, removeInvitation, inboxReady, inboxFailed: loadFailed } = useGroupDirectory();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const { refresh: refreshBudget } = useBudgetSyncStatus();
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const router = useRouter();
  const labels = translations.groups;
  const [selectedInvitation, setInvitation] = useState<GroupInvitation>();
  const invitation = selectedInvitation && invitations.find(item => item.id === selectedInvitation.id);
  const [selectedId, selectRequest] = useState<number>();
  const request = requests.find(row => row.link.id === selectedId);
  const [joined, setJoined] = useState<Pick<Group, 'id' | 'mode'>>();
  const [savingAccess, setSavingAccess] = useState(false);
  useFocusEffect(useCallback(() => { void refreshInvitations(); }, [refreshInvitations]));
  const operation = usePendingSave(`inbox:${user?.userId}`);
  const busy = operation.busy;
  const [responding, setResponding] = useState<'accept' | 'decline'>();
  const [failed, setFailed] = useState(false);

  async function answer(decision: 'accept' | 'decline') {
    if (!user || needsSignIn || offline || (!invitation && !request) || busy) return;
    const task = operation.begin();
    if (!task) return;
    setResponding(decision);
    setFailed(false);
    try {
      if (request) {
        await withBudgetSession(user.userId, headers =>
          decideInviteLink(request.groupId, request.link, decision === 'accept', headers));
        invalidateInbox(request.link.id);
        if (task.visible()) selectRequest(undefined);
        if (decision === 'accept') refreshBudget();
        void refreshInvitations();
        return;
      }
      if (!invitation) return;
      const group = await withBudgetSession(user.userId, (headers) => answerGroupInvitation(invitation.id, decision, headers));
      removeInvitation(invitation.id);
      if (task.visible()) setInvitation(undefined);
      refreshBudget();
      if (decision === 'accept' && task.visible()) {
        setJoined({ id: group?.id ?? invitation.groupId, mode: group?.mode ?? 'ACTIVE' });
      }
      void refresh();
    } catch {
      void refreshInvitations();
      if (task.visible()) setFailed(true);
    } finally {
      setResponding(undefined);
      task.finish();
    }
  }

  function returnToList() {
    if (savingAccess) return;
    operation.detach();
    setResponding(undefined);
    setJoined(undefined);
    setInvitation(undefined);
    selectRequest(undefined);
    setFailed(false);
  }

  usePreventRemove(savingAccess || Boolean(invitation || request || joined), returnToList);

  if (joined) {
    return <PersonalAccountsPicker groupId={joined.id} writable={joined.mode === 'ACTIVE'}
      initial={EMPTY_SHARE_SELECTION} onSaveDraft={() => {}}
      onClose={returnToList} onBusyChange={setSavingAccess} />;
  }

  return (
    <ScreenBackground>
      <FormHeader title={request ? labels.inviteLinks.requests : invitation ? labels.invitation : labels.invitations} disabled={false}
        onBack={request || invitation ? returnToList : () => router.back()} />
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        {invitation || request ? (
          <View style={styles.body}>
            {request && <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <GroupBadge iconKey={request.link.iconKey} iconColor={request.link.iconColor} />
              <Text style={[styles.title, styles.details, { color: colors.textPrimary }]}>
                {labels.inviteLinks.application(request.link.username ?? '', request.link.groupName)}
              </Text>
              <Initials requestId={request.link.id} userId={request.link.applicant} name={request.link.username ?? '?'} />
            </View>}
            {invitation && <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <GroupBadge iconKey={invitation.iconKey} iconColor={invitation.iconColor}
                invitationId={invitation.id} avatar={invitation.invitedByUsername} avatarIndex={invitation.invitedByAvatarIndex} />
              <View style={styles.details}>
                <Text style={[styles.title, { color: colors.textPrimary }]}>{invitation.groupName}</Text>
                {!!invitation.groupDescription && <Text style={{ color: colors.textSecondary }}>{invitation.groupDescription}</Text>}
                <Text style={{ color: colors.textSecondary }}>{labels.invitedBy}: {invitation.invitedByUsername}</Text>
              </View>
              {invitation.memberCount !== undefined && (
                <Text style={{ color: colors.textSecondary }}>{labels.memberCount(invitation.memberCount)}</Text>
              )}
            </View>}
            <View style={styles.actions}>
              {failed && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{labels.answerError}</Text>}
              <AppButton title={request ? labels.inviteLinks.approve : labels.accept} nativeGlass variant="primary" rightIcon="check" loading={responding === 'accept'} disabled={offline || busy}
                onPress={() => { void answer('accept'); }} />
              <AppButton title={labels.decline} rightIcon="decline" nativeGlass loading={responding === 'decline'} disabled={offline || busy}
                onPress={() => { void answer('decline'); }} />
            </View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => { void refreshInvitations(); }} />}>
            {invitations.length > 0 && <Text accessibilityRole="header"
              style={[styles.title, { color: colors.textPrimary }]}>{labels.invitations}</Text>}
            {invitations.map((item) => (
              <GroupCard key={item.id} name={item.groupName} members={[{ invitationId: item.id, username: item.invitedByUsername, avatarIndex: item.invitedByAvatarIndex }]}
                iconKey={item.iconKey} iconColor={item.iconColor}
                onPress={() => { setFailed(false); setInvitation(item); }} />
            ))}
            {requests.length > 0 && <Text accessibilityRole="header"
              style={[styles.title, { color: colors.textPrimary, marginTop: invitations.length ? 12 : 0 }]}>{labels.inviteLinks.requests}</Text>}
            {requests.map(({ link }) => (
              <GroupCard key={'request-' + link.id} name={labels.inviteLinks.application(link.username ?? '', link.groupName)}
                members={[{ username: link.username ?? '', requestId: link.id, userId: link.applicant }]} iconKey={link.iconKey} iconColor={link.iconColor}
                onPress={() => { setFailed(false); selectRequest(link.id); }} />
            ))}
            {!inboxCount && inboxReady && !loadFailed && <Text style={{ color: colors.textSecondary }}>{labels.noInvitations}</Text>}
            {(loadFailed || (offline && !inboxReady)) && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{labels.invitationLoadError}</Text>}
          </ScrollView>
        )}
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { padding: 20, gap: 8, flexGrow: 1 },
  details: { flex: 1, gap: 8 },
  card: { flexDirection: 'row', alignItems: 'flex-start', padding: 16, gap: 8, borderRadius: 16, borderWidth: 1 },
  title: { fontSize: 17, fontWeight: '600' },
  actions: { marginTop: 'auto', gap: 8 },
});
