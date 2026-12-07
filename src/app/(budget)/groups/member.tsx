import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { AccountForm } from '@/components/accounts/account-form';
import { importLocalSharedAccountDisplay, type SharedAccountDisplay } from '@/services/shared-account-display';
import { formatMoney, getCurrencySymbol } from '@/utils/format-money';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { getGroup, getMyOperationPermissions, type OperationPermissions, updateSharedAccountDisplay, groupMembers, removeGroupMember, sharedAccounts, type Group, type GroupMember, type SharedAccount } from '@/api/api-groups';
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
import type { Account } from '@/models/account';
import { currencyFractionDigits, parseAmountToMinor } from '@/utils/money';

type MemberDetails = { group: Group; actor: GroupMember; member: GroupMember; shares: SharedAccount[] };

function displayedAccount(share: SharedAccount): { account: Account; hidden: boolean } {
  const balance = !share.balanceVisible || share.balance == null ? null
    : parseAmountToMinor(String(share.balance), currencyFractionDigits(share.currencyCode));
  return {
    hidden: balance === null,
    account: {
      syncId: share.accountSyncId, serverId: share.accountId, serverVersion: null,
      name: share.name, ownerId: share.ownerId, ownerUsername: share.ownerUsername, currencyCode: share.currencyCode, iconKey: share.iconKey ?? 'cash',
      iconColor: share.color ?? null, archivedAt: share.display?.archivedAt ?? null, description: null, isHidden: share.display?.hidden ? 1 : 0,
      balanceMinor: balance ?? 0, openingBalanceMinor: 0,
    },
  };
}

function SharedAccountDetails({ groupId, share, onClose, onDisplaySaved }: {
  groupId: number; share: SharedAccount; onClose: () => void; onDisplaySaved: (display: SharedAccountDisplay) => void;
}) {
  const { locale, translations } = useLanguage();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const { refresh: refreshBudget } = useBudgetSyncStatus();
  const userId = needsSignIn ? undefined : user?.userId;
  const [{ account, hidden }] = useState(() => displayedAccount(share));

  const [rights, setRights] = useState<OperationPermissions>();
  useEffect(() => {
    if (!userId || share.accountId == null) return;
    let active = true;
    const accountId = share.accountId;
    void withBudgetSession(userId, () => getMyOperationPermissions(groupId, accountId))
      .then((value) => { if (active) setRights(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [groupId, share.accountId, userId, withBudgetSession]);

  return (
    <AccountForm account={account} onSaved={onClose} onCancel={onClose} sharedView={{
      title: translations.sharing.viewAccount(share.name, share.ownerUsername),
      permissions: rights,
      balanceLabel: hidden ? `****** ${getCurrencySymbol(account.currencyCode)}` : formatMoney(account.balanceMinor, account.currencyCode, locale),
      saveDisplay: async (hidden, archived) => {
        if (!userId) throw new Error('Budget session is unavailable');
        const updated = await withBudgetSession(userId, (headers) =>
          updateSharedAccountDisplay(groupId, share.id, hidden, archived, headers));
        onDisplaySaved(updated);
        refreshBudget();
      },
    }} />
  );
}

export default function GroupMemberScreen() {
  const params = useLocalSearchParams<{ groupId: string; memberId: string; name?: string }>();
  const groupId = Number(params.groupId);
  const memberId = Number(params.memberId);
  const router = useRouter();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const { waitForRefresh } = useGroupDirectory();
  const { locale, translations } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const [data, setData] = useState<MemberDetails>();
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<SharedAccount>();
  const pending = useRef(false);

  useFocusEffect(useCallback(() => {
    if (!userId || !Number.isSafeInteger(groupId) || !Number.isSafeInteger(memberId)) return;
    let active = true;
    void waitForRefresh().then(() => withBudgetSession(userId, async (headers) => {
      const [group, members, allShares] = await Promise.all([getGroup(groupId), groupMembers(groupId), sharedAccounts(groupId)]);
      const actor = members.find((item) => String(item.userId) === userId);
      const member = members.find((item) => item.userId === memberId);
      if (!actor || !member) throw new Error('Membership unavailable');
      const shares = allShares.filter((share) => share.active && share.ownerId === memberId);
      const display = await importLocalSharedAccountDisplay(userId, [{ groupId, accounts: shares }], headers);
      if (active) {
        setError(false);
        setData({ group, actor, member, shares: shares.map((share) => ({ ...share, display: display.get(share.accountSyncId) })) });
      }
    })).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [groupId, memberId, userId, waitForRefresh, withBudgetSession]));

  async function remove() {
    if (!userId || pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      await withBudgetSession(userId, (headers) => removeGroupMember(groupId, memberId, headers));
      router.back();
    } catch {
      Alert.alert(labels.member, labels.removeMemberError, [{ text: translations.common.ok }]);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  function confirmRemoval() {
    Alert.alert(labels.removeMemberConfirm, undefined, [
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
          right={data && <Initials name={data.member.username} />}
          onBack={() => router.back()} disabled={saving} />
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
          {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{labels.memberLoadError}</Text>}
          {data && <>
            {data.shares.length > 0 && <Text style={{ color: colors.textSecondary, marginBottom: 6 }}>
              {translations.sharing.providedAccountAccess}
            </Text>}
            {data.shares.length === 0 && <Text style={{ color: colors.textSecondary }}>{translations.sharing.noSharedAccounts}</Text>}
            {data.shares.map((share) => {
              const { account, hidden } = displayedAccount(share);
              const archived = account.archivedAt;
              const shown = archived ? { ...account, name: `${account.name} (${translations.accounts.accountArchived})` } : account;
              return <AccountCard key={share.id} account={shown} locale={locale}
                balanceLabel={hidden ? `****** ${getCurrencySymbol(account.currencyCode)}` : undefined} onPress={() => setSelected(share)} />;
            })}
          </>}
        </ScrollView>
        {canRemove && <View style={[styles.actions, { marginBottom: -Math.min(24, bottom) }]}>
          <AppButton title={labels.removeMember} nativeGlass variant="danger" rightIcon="delete"
            disabled={saving} onPress={confirmRemoval} />
        </View>}
        <FormScreen visible={selected !== undefined} onBack={() => setSelected(undefined)}>
          {selected && <SharedAccountDetails groupId={groupId} share={selected} onClose={() => setSelected(undefined)}
            onDisplaySaved={(display) => setData((current) => current && ({
              ...current, shares: current.shares.map((share) => share.id === selected.id ? { ...share, display } : share),
            }))} />}
        </FormScreen>
      </SafeAreaView>
    </ScreenBackground>
  );
}
