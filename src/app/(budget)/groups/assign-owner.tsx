import { InfoMessage } from '@/components/info-message';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { usePendingSave } from '@/hooks/use-pending-save';
import { showAlert } from '@/components/show-alert';
import { useOffline } from '@/hooks/use-offline';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/api/api-error';
import { useSQLiteContext } from 'expo-sqlite';
import { publishBudgetMutation } from '@/database/budget-mutation';
import { cacheGroupMode } from '@/services/group-snapshot-cache';
import { archiveGroup, deleteGroup, getGroupExitOptions, assignOwnerAndLeave, listOwnershipCandidates, type OwnershipCandidate } from '@/api/api-groups';
import { AccountCardSurface } from '@/components/accounts/account-card';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { formStyles } from '@/components/form-styles';
import { groupCardLayout, Initials } from '@/components/groups/group-card';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function AssignGroupOwnerScreen() {
  return <AssignOwnerForm fromAccount={false} />;
}

export function AssignOwnerForm({ fromAccount }: { fromAccount: boolean }) {
  const { groupId, name } = useLocalSearchParams<{ groupId: string; name: string }>();
  const router = useRouter();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const offline = useOffline();
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const labels = translations.groups;
  const database = useSQLiteContext();
  const { refresh: refreshDirectory } = useGroupDirectory();
  const [canDelete, setCanDelete] = useState<boolean>();
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [members, setMembers] = useState<OwnershipCandidate[]>([]);
  const [selected, setSelected] = useState<number>();
  const operation = usePendingSave(`group:${userId}:${groupId}`);
  const busy = operation.busy;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!userId || offline || loaded) return;
    let active = true;
    void withBudgetSession(userId, async () => fromAccount
      ? getGroupExitOptions(Number(groupId))
      : { candidates: await listOwnershipCandidates(Number(groupId)), canDelete: undefined })
      .then((options) => {
        if (!active) return;
        setMembers(options.candidates);
        setCanDelete(options.canDelete);
        setLoaded(true);
        setFailed(false);
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [groupId, userId, withBudgetSession, fromAccount, attempt, offline, loaded]);

  async function finishGroup(remove: boolean) {
    if (!userId || offline || busy || !fromAccount || canDelete !== remove) return;
    const task = operation.begin();
    if (!task) return;
    setFinishing(true);
    const id = Number(groupId);
    try {
      const group = await withBudgetSession(userId, async (headers) => {
        if (!remove) return archiveGroup(id, true, headers);
        await deleteGroup(id, headers);
        return null;
      });
      try {
        if (group) await cacheGroupMode(database, group);
        else await database.runAsync(`UPDATE group_snapshot_cache SET payload=json_remove(payload,
          '$.groups[' || j.key || ']')
          FROM (SELECT key FROM group_snapshot_cache, json_each(payload,'$.groups')
            WHERE json_extract(value,'$.source.group.id')=?) j WHERE id=1`, id);
        publishBudgetMutation(database);
      } catch {
        if (__DEV__) console.warn('Failed to update group cache after group exit');
      }
      if (!task.visible() || fromAccount) void refreshDirectory();
      if (task.visible()) router.dismissTo(fromAccount ? '/settings/account' : '/groups');
    } catch (error) {
      const history = remove && error instanceof ApiError && error.status === 409;
      if (history) setCanDelete(false);
      if (task.visible()) showAlert(remove ? labels.delete : labels.archive,
        history ? labels.deleteHistory : remove ? labels.deleteError : labels.archiveError);
    } finally {
      task.finish();
      setFinishing(false);
    }
  }

  function confirmGroupAction(remove: boolean) {
    showAlert(remove ? labels.deleteConfirmation : labels.confirmArchive,
      remove ? undefined : labels.archiveConfirmation, [
        { text: translations.common.cancel, style: 'cancel' },
        { text: translations.common.confirmAction, style: 'destructive', onPress: () => void finishGroup(remove) },
      ]);
  }

  async function save() {
    if (!userId || selected === undefined || busy) return;
    const task = operation.begin();
    if (!task) return;
    setFailed(false);
    try {
      await withBudgetSession(userId, (headers) => assignOwnerAndLeave(Number(groupId), selected, headers));
      if (!task.visible() || fromAccount) void refreshDirectory();
      if (task.visible()) router.dismissTo(fromAccount ? '/settings/account' : '/groups');
    } catch {
      setFailed(true);
    } finally {
      task.finish();
    }
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={formStyles.screen}>
        <FormHeader title={`${labels.leave} ${name}`} onBack={() => { operation.detach(); router.back(); }} disabled={false} />
        <ScrollView contentContainerStyle={formStyles.content}>
          {loaded && <InfoMessage tone="warning">
            {members.length === 0 ? labels.noSuccessor : members.some(member => member.eligible)
              ? labels.ownerCannotLeave : labels.premiumSuccessor}
          </InfoMessage>}
          {failed && !loaded && <AppButton nativeGlass title={translations.auth.retry} disabled={offline}
            onPress={() => { setFailed(false); setAttempt(value => value + 1); }} />}
          {failed && <InfoMessage tone="error">{labels.leaveError}</InfoMessage>}
          {members.map((member) => (
            <Pressable key={member.userId} disabled={!member.eligible || busy} accessibilityRole="radio"
              accessibilityState={{ checked: selected === member.userId, disabled: !member.eligible || busy }}
              onPress={() => setSelected(member.userId)}
              style={[groupCardLayout, member.eligible ? null : { backgroundColor: colors.surface, opacity: 0.6 }]}>
              {member.eligible && <AccountCardSurface />}
              <Initials userId={member.userId} name={member.username} />
              <Text style={{ flex: 1, color: colors.textPrimary }}>{member.username}</Text>
              {member.eligible && <View style={{ width: 23, height: 23, borderRadius: 12, borderWidth: 1,
                borderColor: selected === member.userId ? colors.accent : colors.border, justifyContent: 'center', alignItems: 'center' }}>
                {selected === member.userId && <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: colors.accent }} />}
              </View>}
            </Pressable>
          ))}
        </ScrollView>
        <View style={formStyles.actions}>
          <AppButton title={labels.assignAndLeave} nativeGlass variant="primaryDanger" disabled={offline || selected === undefined || busy}
            loading={busy && !finishing} onPress={() => showAlert(labels.assignAndLeaveConfirm, undefined, [
              { text: translations.common.cancel, style: 'cancel' },
              { text: translations.common.confirmAction, style: 'destructive', onPress: () => { void save(); } },
            ])} />
          {fromAccount && canDelete !== undefined && (
            <AppButton title={canDelete ? labels.delete : labels.archive} nativeGlass
              variant={canDelete ? 'danger' : 'default'} rightIcon={canDelete ? 'delete' : 'archive'}
              disabled={offline || busy} loading={finishing} onPress={() => confirmGroupAction(canDelete)} />
          )}
          <AppButton title={translations.common.cancel} rightIcon="cancel" nativeGlass disabled={busy} onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}
