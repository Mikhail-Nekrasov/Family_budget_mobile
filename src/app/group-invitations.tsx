import { useOffline } from '@/hooks/use-offline';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { useFocusEffect, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { answerGroupInvitation, type Group, type GroupInvitation } from '@/api/api-groups';
import { FormHeader } from '@/components/form-header';
import { GroupCard } from '@/components/groups/group-card';
import { EMPTY_SHARE_SELECTION, PersonalAccountsPicker } from '@/components/groups/personal-accounts-picker';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function GroupInvitationScreen() {
  const offline = useOffline();
  const { invitations, refresh, removeInvitation, loading, failed: loadFailed } = useGroupDirectory();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const { refresh: refreshBudget } = useBudgetSyncStatus();
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const router = useRouter();
  const labels = translations.groups;
  const [invitation, setInvitation] = useState<GroupInvitation>();
  const [joined, setJoined] = useState<Pick<Group, 'id' | 'mode'>>();
  const [savingAccess, setSavingAccess] = useState(false);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const pending = useRef(false);
  const closeAfterAnswer = useRef(false);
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
        setJoined({ id: group?.id ?? invitation.groupId, mode: group?.mode ?? 'ACTIVE' });
      } else {
        closeAfterAnswer.current = !invitations.some((item) => item.id !== invitation.id);
        setInvitation(undefined);
      }
      void refresh();
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!busy && closeAfterAnswer.current) {
      closeAfterAnswer.current = false;
      router.back();
    }
  }, [busy, router]);

  usePreventRemove(busy || savingAccess || Boolean(invitation && !joined), () => {
    if (!busy && !savingAccess) setInvitation(undefined);
  });

  if (joined) {
    return <PersonalAccountsPicker groupId={joined.id} writable={joined.mode === 'ACTIVE'}
      initial={EMPTY_SHARE_SELECTION} onSaveDraft={() => {}}
      onClose={() => { if (!savingAccess) router.dismissTo('/groups'); }} onBusyChange={setSavingAccess} />;
  }

  return (
    <ScreenBackground>
      <FormHeader title={invitation ? labels.invitation : labels.invitations} disabled={busy}
        onBack={() => invitation ? setInvitation(undefined) : router.back()} />
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        {invitation ? (
          <View style={styles.body}>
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
              <AppButton title={labels.accept} nativeGlass variant="primary" rightIcon="check" disabled={offline || busy}
                onPress={() => { void answer('accept'); }} />
              <AppButton title={labels.decline} nativeGlass disabled={offline || busy}
                onPress={() => { void answer('decline'); }} />
            </View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => { void refresh(); }} />}>
            {invitations.map((item) => (
              <GroupCard key={item.id} name={item.groupName} members={[item.invitedByUsername]}
                onPress={() => { setFailed(false); setInvitation(item); }} />
            ))}
            {!invitations.length && !loading && !loadFailed && <Text style={{ color: colors.textSecondary }}>{labels.noInvitations}</Text>}
            {loadFailed && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{labels.invitationLoadError}</Text>}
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
