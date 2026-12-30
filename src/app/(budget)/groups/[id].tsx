import { InfoMessage } from '@/components/info-message';
import { usePendingSave } from '@/hooks/use-pending-save';
import { showAlert } from '@/components/show-alert';
import { useOffline } from '@/hooks/use-offline';
import { rememberMemberPreview } from '@/services/group-member-preview';
import { useSQLiteContext } from 'expo-sqlite';
import { publishBudgetMutation } from '@/database/budget-mutation';
import { cacheGroupMode, readGroupCache, writeGroupSummaryPreference } from '@/services/group-snapshot-cache';
import { AppSwitch } from '@/components/app-switch';
import { FormScreen } from '@/components/form-screen';
import { AccountPermissionsScreen } from '@/components/groups/account-permissions-screen';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { archiveGroup, deleteGroup, getGroup, getGroupPreference, groupMembers, listOwnedGroupAccounts, saveGroupPreference, sharedAccounts, type Group, type GroupMember, type SharedAccount } from '@/api/api-groups';
import { ApiError } from '@/api/api-error';
import { AccountCardSurface } from '@/components/accounts/account-card';
import { GroupSummaryButton } from '@/components/groups/group-summary-button';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { AvatarStack, groupCardLayout, Initials } from '@/components/groups/group-card';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function GroupScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const groupId = Number(id);
  const database = useSQLiteContext();
  const router = useRouter();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const { translations } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const [permissionAccount, setPermissionAccount] = useState<{ id: number; name: string }>();
  const permissionsBusy = useRef(false);
  const { groups: directory, refresh: refreshDirectory, preferences, rememberPreference } = useGroupDirectory();
  const [data, setData] = useState<{ group: Group; members: GroupMember[]; shares: SharedAccount[]; analyticsEnabled?: boolean; ownedAccounts: { id: number; name: string }[] } | undefined>(() => {
    const group = userId ? directory.find(({ id }) => id === groupId) : undefined;
    return group ? { group, members: group.members, shares: [], analyticsEnabled: preferences.get(groupId), ownedAccounts: [] } : undefined;
  });
  const hydrated = useRef(false);
  const preferenceVersion = useRef(0);
  const [failed, setFailed] = useState(false);
  const offline = useOffline();
  const operation = usePendingSave(`group:${userId}:${groupId}`);
  const busy = operation.busy;
  const generation = useRef(0);
  const analyticsPending = useRef(false);
  const analytics = usePendingSave(`analytics:${userId}:${groupId}`);
  const analyticsRequested = useRef<boolean | undefined>(undefined);
  const [optimisticAnalytics, setOptimisticAnalytics] = useState<boolean>();

  const refresh = useCallback(async () => {
    if (!userId || !Number.isSafeInteger(groupId)) return;
    const current = ++generation.current;
    setFailed(false);
    const version = preferenceVersion.current;
    try {
      if (!hydrated.current) {
        const cache = await readGroupCache(database).catch(() => undefined);
        const item = cache?.groups.find(({ source }) => source.group.id === groupId);
        if (item && current === generation.current) {
          const snapshot = item.snapshot;
          const members = snapshot?.members;
          const member = members?.find(({ userId: id }) => String(id) === userId);
          const ownedAccounts = member?.owner || member?.role === 'ADMIN' ? snapshot?.accounts ?? [] : [];
          setData((existing) => ({
            group: existing?.group ?? item.source.group,
            members: existing?.members.length ? existing.members : members ?? [],
            shares: snapshot?.shares.map(({ account }) => account) ?? [],
            analyticsEnabled: existing?.analyticsEnabled ?? item.source.showInPersonalBudget, ownedAccounts,
          }));
        }
      }
      if (offline || current !== generation.current) return;
      const result = await withBudgetSession(userId, async () => {
        const preference = getGroupPreference(groupId).then(value => {
          if (current === generation.current && version === preferenceVersion.current && !analyticsPending.current) {
            rememberPreference(groupId, value.showInPersonalBudget);
          }
          return value;
        });
        const [group, members, shares, saved] = await Promise.all([
          getGroup(groupId), groupMembers(groupId), sharedAccounts(groupId), preference,
        ]);
        const currentMember = members.find((member) => String(member.userId) === userId);
        const ownedAccounts = currentMember?.role === 'ADMIN' || currentMember?.owner
          ? await listOwnedGroupAccounts(groupId).catch(() => []) : [];
        return { group, members, shares, ownedAccounts, analyticsEnabled: saved.showInPersonalBudget };
      });
      if (current === generation.current) {
        hydrated.current = true;
        const currentPreference = version === preferenceVersion.current && !analyticsPending.current;
        setData(old => currentPreference ? result : { ...result, analyticsEnabled: old?.analyticsEnabled });
      }
    } catch (error) {
      if (current === generation.current) {
        setFailed(true);
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) setData(undefined);
      }
    }
  }, [database, groupId, offline, userId, withBudgetSession, rememberPreference]);

  useFocusEffect(useCallback(() => {
    void refresh();
    return () => { ++generation.current; };
  }, [refresh]));

  async function changeAnalytics(enabled: boolean) {
    if (offline || !userId) return;
    if (analytics.busy && !analyticsPending.current) return;
    ++preferenceVersion.current;
    analyticsRequested.current = enabled;
    setOptimisticAnalytics(enabled);
    const task = analytics.begin();
    if (!task) return;
    analyticsPending.current = true;
    try {
      while (analyticsRequested.current !== undefined) {
        const choice = analyticsRequested.current;
        analyticsRequested.current = undefined;
        await withBudgetSession(userId, async (headers) => {
          await saveGroupPreference(groupId, choice, headers);
          await writeGroupSummaryPreference(database, groupId, 'showInPersonalBudget', choice);
        });
        ++preferenceVersion.current;
        rememberPreference(groupId, choice);
        setData((current) => current && { ...current, analyticsEnabled: choice });
        publishBudgetMutation(database);
      }
    } catch {
      analyticsRequested.current = undefined;
      if (task.visible()) showAlert(labels.includeInSummary, labels.editError);
    } finally {
      analyticsPending.current = false;
      task.finish();
      setOptimisticAnalytics(undefined);
    }
  }

  async function changeArchiveStatus(archived: boolean) {
    if (offline || !userId || busy) return;
    const task = operation.begin();
    if (!task) return;
    try {
      const group = await withBudgetSession(userId, (headers) => archiveGroup(groupId, archived, headers));
      await cacheGroupMode(database, group);
      if (!archived) {
        const preference = await getGroupPreference(groupId).catch(() => undefined);
        if (preference) {
          rememberPreference(groupId, preference.showInPersonalBudget);
          await writeGroupSummaryPreference(database, groupId, 'showInPersonalBudget', preference.showInPersonalBudget);
          await writeGroupSummaryPreference(database, groupId, 'selectedInSummary', preference.selectedInSummary);
        }
      }
      setData((current) => current && { ...current, group });
      publishBudgetMutation(database);
      if (!task.visible()) void refreshDirectory();
      if (task.visible()) router.dismissTo({ pathname: '/groups', params: { tab: archived ? 'active' : 'archived', changed: String(Date.now()) } });
    } catch {
      if (task.visible()) showAlert(archived ? labels.archive : labels.restore, labels.archiveError, [{ text: translations.common.ok }]);
    } finally {
      task.finish();
    }
  }

  function confirmArchiveGroup() {
    showAlert(labels.confirmArchive, labels.archiveConfirmation, [
      { text: translations.common.cancel, style: 'cancel' },
      { text: translations.common.confirmAction, onPress: () => { void changeArchiveStatus(true); } },
    ]);
  }

  async function removeGroup() {
    if (offline || !userId || busy) return;
    const task = operation.begin();
    if (!task) return;
    try {
      await withBudgetSession(userId, (headers) => deleteGroup(groupId, headers));
      if (!task.visible()) void refreshDirectory();
      if (task.visible()) router.back();
    } catch (error) {
      const message = error instanceof ApiError && error.status === 409 ? labels.deleteHistory : labels.deleteError;
      if (task.visible()) showAlert(labels.delete, message, [{ text: translations.common.ok }]);
    } finally {
      task.finish();
    }
  }

  function confirmDeleteGroup() {
    showAlert(labels.deleteConfirmation, undefined, [
      { text: translations.common.cancel, style: 'cancel' },
      { text: translations.common.confirmAction, style: 'destructive', onPress: () => { void removeGroup(); } },
    ]);
  }

  const ownMembership = data?.members.find((member) => String(member.userId) === userId);
  const archived = data?.group.mode === 'ARCHIVED';
  const analyticsEnabled = !archived && (optimisticAnalytics ?? preferences.get(groupId) ?? data?.analyticsEnabled ?? false);
  const canInvite = data?.group.mode === 'ACTIVE' && Boolean(ownMembership?.owner || ownMembership?.role === 'ADMIN');

  const available = Boolean(data);
  const analyticsDisabled = offline || !analyticsEnabled;
  const headerRight = useCallback(() => available
    ? <GroupSummaryButton groupId={groupId} disabled={analyticsDisabled} />
    : null, [available, groupId, analyticsDisabled]);
  const headerItems = useCallback(() => available ? [
    { type: 'custom' as const, element: <GroupSummaryButton groupId={groupId} disabled={analyticsDisabled} />, hidesSharedBackground: true },
  ] : [], [available, groupId, analyticsDisabled]);

  return (
    <ScreenBackground>
      <Stack.Screen options={{ title: data?.group.name ?? name ?? labels.title,
        headerRight, unstable_headerRightItems: headerItems,
      }} />
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        {canInvite && <View style={styles.top}>
          <AppButton title={labels.invite} nativeGlass rightSymbol="＋" disabled={offline || busy} onPress={() => router.push({ pathname: '/groups/invite', params: { owner: ownMembership?.owner ? '1' : '0', groupId: String(groupId) } })} />
        </View>}
        <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => { void refresh(); }} />}>
          {data && <Text style={[styles.memberCount, { color: colors.textSecondary }]}>{labels.memberCount(data.members.length)}</Text>}
          {data?.members.map((member) => {
            const self = String(member.userId) === userId;
            const accounts = data.shares.filter((share) => share.active && share.ownerId === member.userId);
            return (
              <Pressable key={member.userId} accessibilityRole="button" disabled={self && archived}
                onPress={() => {
                  if (self) {
                    router.push({ pathname: '/groups/my-accounts', params: { groupId: String(groupId), mode: data.group.mode, name: data.group.name } });
                    return;
                  }
                    const actor = data.members.find(({ userId: id }) => String(id) === userId);
                    if (hydrated.current && actor) rememberMemberPreview(database, {
                      group: data.group, member, actor, shares: accounts,
                    });
                    router.push({ pathname: '/groups/member', params: { groupId: String(groupId), memberId: String(member.userId), name: member.username } });
                }}
                style={({ pressed }) => [groupCardLayout, { opacity: self && archived ? 0.55 : pressed ? 0.75 : 1 }]}>
                <AccountCardSurface />
                <Initials userId={member.userId} name={member.username} />
                <Text style={[styles.name, { color: colors.textPrimary }]}>{member.username}</Text>
                {(self || member.owner) && <Text style={{ color: colors.textSecondary }}>
                  {self ? labels.you : labels.roleOwner}
                </Text>}
                <AvatarStack names={accounts.map((account) => account.name)} icons={accounts.map((account) => account.iconKey)}
                  iconColors={accounts.map((account) => account.color)} />
              </Pressable>
            );
          })}
          {data?.ownedAccounts.map((account) => (
            <AppButton key={account.id} title={`${translations.sharing.permissions} · ${account.name}`}
              nativeGlass disabled={offline || archived} onPress={() => setPermissionAccount(account)} />
          ))}
        </ScrollView>
        {failed && <InfoMessage style={{ marginHorizontal: 20, marginBottom: 8 }} tone={offline ? 'info' : 'error'}>{labels.loadGroupError}</InfoMessage>}
        {ownMembership && data && (
          <View style={styles.footer}>
            <AppSwitch formLabel label={labels.includeInSummary} value={analyticsEnabled}
              disabled={offline || archived} onValueChange={(enabled) => { void changeAnalytics(enabled); }} />
            <AppButton title={translations.sharing.button} nativeGlass rightIcon="unlock" disabled={offline || busy || archived}
              onPress={() => router.push({ pathname: '/groups/my-accounts', params: { groupId: String(groupId), mode: data.group.mode, name: data.group.name } })} />
          </View>
        )}
        {ownMembership && data && (!ownMembership.owner || data.group.mode !== 'ACTIVE') && (
          <View style={styles.footer}>
            <AppButton title={labels.groupSettings} nativeGlass disabled={offline || busy || archived}
              onPress={() => router.push({ pathname: '/groups/new', params: { groupId: String(groupId) } })} />
          </View>
        )}
        {ownMembership?.owner && data && (
          <View style={styles.footer}>
            {data.group.mode === 'ACTIVE' && (
              <AppButton title={labels.groupSettings} nativeGlass disabled={offline || busy}
                onPress={() => router.push({ pathname: '/groups/new', params: { groupId: String(groupId) } })} />
            )}
            <AppButton title={data.group.mode === 'ARCHIVED' ? labels.restore : labels.archive} nativeGlass
              rightIcon={data.group.mode === 'ARCHIVED' ? 'restore' : 'archive'} disabled={offline || busy}
              onPress={() => { if (data.group.mode === 'ARCHIVED') showAlert(labels.confirmRestore, undefined, [
                { text: translations.common.cancel, style: 'cancel' },
                { text: translations.common.confirmAction, onPress: () => { void changeArchiveStatus(false); } },
              ]); else confirmArchiveGroup(); }} />
            <AppButton title={labels.delete} nativeGlass variant="danger" rightIcon="delete"
              disabled={offline || busy} onPress={confirmDeleteGroup} />
          </View>
        )}
        <FormScreen visible={permissionAccount !== undefined}
          onBack={() => { permissionsBusy.current = false; setPermissionAccount(undefined); }}>
          {permissionAccount && <AccountPermissionsScreen groupId={groupId}
            accountId={permissionAccount.id} accountName={permissionAccount.name} includeCurrentUser
            onBusyChange={(value) => { permissionsBusy.current = value; }}
            onClose={() => setPermissionAccount(undefined)} />}
        </FormScreen>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { paddingHorizontal: 20, paddingTop: 12 },
  content: { padding: 20, gap: 4 },
  memberCount: { fontSize: 15, fontWeight: '600', marginBottom: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '600' },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10, gap: 12 },
});
