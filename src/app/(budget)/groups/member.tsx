import { InfoMessage } from '@/components/info-message';
import { usePendingSave } from '@/hooks/use-pending-save';
import { showAlert } from '@/components/show-alert';
import { useOffline } from '@/hooks/use-offline';
import { displayedAccount, SharedAccountDetails } from '@/components/accounts/shared-account-details';
import { ApiError } from '@/api/api-error';
import { clearMemberPreview, readMemberPreview, rememberMemberPreview, type MemberDetails } from '@/services/group-member-preview';
import { useSQLiteContext } from 'expo-sqlite';
import { readGroupCache } from '@/services/group-snapshot-cache';
import { importLocalSharedAccountDisplay } from '@/services/shared-account-display';
import { getCurrencySymbol } from '@/utils/format-money';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { getGroup, getMyOperationPermissions, type OperationPermissions, groupMembers, removeGroupMember, sharedAccounts, type SharedAccount } from '@/api/api-groups';
import { AccountCard } from '@/components/accounts/account-card';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { FormScreen } from '@/components/form-screen';
import { formStyles as styles } from '@/components/form-styles';
import { Initials } from '@/components/groups/group-card';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function GroupMemberScreen() {
  const offline = useOffline();
  const params = useLocalSearchParams<{ groupId: string; memberId: string; name?: string }>();
  const groupId = Number(params.groupId);
  const memberId = Number(params.memberId);
  const router = useRouter();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const { waitForRefresh, refresh: refreshDirectory } = useGroupDirectory();
  const { locale, translations } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const db = useSQLiteContext();
  const [details, setData] = useState<MemberDetails | undefined>(() =>
    userId ? readMemberPreview(db, userId, groupId, memberId) : undefined);
  const data = details?.group.id === groupId && details.member.userId === memberId
    && String(details.actor.userId) === userId ? details : undefined;
  const [error, setError] = useState(false);
  const operation = usePendingSave(`member:${userId}:${groupId}:${memberId}`);
  const saving = operation.busy;
  const [selected, setSelected] = useState<{ share: SharedAccount; rights?: OperationPermissions }>();
  const [opening, setOpening] = useState(false);
  const rightsCache = useRef<Record<number, OperationPermissions>>({});
  const mounted = useRef(false);

  useFocusEffect(useCallback(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []));

  async function openAccount(share: SharedAccount) {
    if (!userId || share.accountId == null || opening) return;
    const accountId = share.accountId;
    setOpening(true);
    try {
      const cache = await readGroupCache(db).catch(() => undefined);
      const cached = cache?.groups.find(({ source }) => source.group.id === groupId)?.options?.[share.id]?.permissions;
      const rights = cached ?? rightsCache.current[share.id] ?? (offline ? undefined : await withBudgetSession(userId,
        () => getMyOperationPermissions(groupId, accountId)));
      if (mounted.current) {
        if (rights) rightsCache.current[share.id] = rights;
        setSelected({ share, rights });
      }
    } catch {
      if (mounted.current) showAlert(share.name, labels.memberLoadError);
    } finally {
      setOpening(false);
    }
  }

  useFocusEffect(useCallback(() => {
    if (!userId || !Number.isSafeInteger(groupId) || !Number.isSafeInteger(memberId)) {
      setData(undefined);
      return;
    }
    let active = true;
    let refreshed = false;
    setError(false);
    void readGroupCache(db).then((cache) => {
      if (!active || refreshed) return;
      const item = cache?.groups.find(({ source }) => source.group.id === groupId);
      const snapshot = item?.snapshot;
      const actor = snapshot?.members?.find(({ userId: id }) => String(id) === userId);
      const member = snapshot?.members?.find(({ userId: id }) => id === memberId);
      if (!item || !snapshot || !actor || !member) return;
      const shares = snapshot.shares.map(({ account }) => account).filter((share) => share.active && share.ownerId === memberId);
      setData((current) => current?.group.id === groupId && current.member.userId === memberId
        && String(current.actor.userId) === userId ? current : { group: item.source.group, actor, member, shares });
    }).catch(() => undefined);

    if (offline) return () => { active = false; };
    void waitForRefresh().then(() => withBudgetSession(userId, async (headers) => {
      const [group, members, allShares] = await Promise.all([getGroup(groupId), groupMembers(groupId), sharedAccounts(groupId)]);
      const actor = members.find((item) => String(item.userId) === userId);
      const member = members.find((item) => item.userId === memberId);
      if (!actor || !member) {
        if (active) {
          refreshed = true;
          clearMemberPreview(db, userId, groupId, memberId);
          setData(undefined);
          setError(true);
        }
        return;
      }
      const shares = allShares.filter((share) => share.active && share.ownerId === memberId);
      if (!active) return;
      refreshed = true;
      const details = { group, actor, member, shares };
      rememberMemberPreview(db, details);
      setData(details);

      const display = await importLocalSharedAccountDisplay(userId, [{ groupId, accounts: shares }], headers);
      if (active) {
        const updated = { ...details, shares: shares.map((share) => ({ ...share, display: display.get(share.accountSyncId) })) };
        rememberMemberPreview(db, updated);
        setData(updated);
      }
    })).catch((failure: unknown) => {
      if (!active) return;
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
        refreshed = true;
        clearMemberPreview(db, userId, groupId, memberId);
        setData(undefined);
      }
      setError(true);
    });
    return () => { active = false; };
  }, [db, groupId, memberId, offline, userId, waitForRefresh, withBudgetSession]));

  async function remove() {
    if (!userId || saving) return;
    const task = operation.begin();
    if (!task) return;
    try {
      await withBudgetSession(userId, (headers) => removeGroupMember(groupId, memberId, headers));
      void refreshDirectory();
      if (task.visible()) router.back();
    } catch {
      if (task.visible()) showAlert(labels.member, labels.removeMemberError, [{ text: translations.common.ok }]);
    } finally {
      task.finish();
    }
  }

  function confirmRemoval() {
    showAlert(labels.removeMemberConfirm, undefined, [
      { text: translations.common.cancel, style: 'cancel' },
      { text: translations.common.confirmAction, style: 'destructive', onPress: () => { void remove(); } },
    ]);
  }

  const canRemove = data && data.group.mode !== 'ARCHIVED' && !data.member.owner
    && data.actor.userId !== data.member.userId
    && (data.actor.owner || (data.actor.role === 'ADMIN' && data.member.role !== 'ADMIN'));

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        <FormHeader title={data?.member.username ?? params.name ?? labels.member}
          right={(data || params.name) && <Initials userId={memberId} name={data?.member.username ?? params.name ?? ''} />}
          onBack={() => { operation.detach(); router.back(); }} disabled={false} />
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
          {error && <InfoMessage tone={offline ? 'info' : 'error'}>{labels.memberLoadError}</InfoMessage>}
          {data && <>
            {data.shares.length > 0 && <Text style={{ color: colors.textSecondary, marginBottom: 6 }}>
              {translations.sharing.providedAccountAccess}
            </Text>}
            {data.shares.length === 0 && <InfoMessage>{translations.sharing.noSharedAccounts}</InfoMessage>}
            {data.shares.map((share) => {
              const { account, hidden } = displayedAccount(share);
              const archived = account.archivedAt;
              const shown = archived ? { ...account, name: `${account.name} (${translations.accounts.accountArchived})` } : account;
              return <AccountCard key={share.id} account={shown} locale={locale}
                balanceLabel={hidden ? `****** ${getCurrencySymbol(account.currencyCode)}` : undefined} onPress={() => { void openAccount(share); }} />;
            })}
          </>}
        </ScrollView>
        {canRemove && <View style={[styles.actions, { marginBottom: -Math.min(24, bottom) }]}>
          <AppButton title={labels.removeMember} nativeGlass variant="danger" rightIcon="delete"
            disabled={offline || saving} onPress={confirmRemoval} />
        </View>}
        <FormScreen visible={selected !== undefined} onBack={() => setSelected(undefined)}>
          {selected && <SharedAccountDetails groupId={groupId} share={selected.share} rights={selected.rights} onClose={() => setSelected(undefined)}
            onDisplaySaved={(display) => setData((current) => current && ({
              ...current, shares: current.shares.map((share) => share.id === selected.share.id ? { ...share, display } : share),
            }))} />}
        </FormScreen>
      </SafeAreaView>
    </ScreenBackground>
  );
}
