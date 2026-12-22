import { useOffline } from '@/hooks/use-offline';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BulkAccountPermissions } from '@/components/groups/bulk-account-permissions';
import { readGroupCache } from '@/services/group-snapshot-cache';
import { formatMoney } from '@/utils/format-money';
import { FormScreen } from '@/components/form-screen';
import { AccountPermissionsScreen } from '@/components/groups/account-permissions-screen';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { sharedAccounts, type SharedAccount } from '@/api/api-groups';
import { AppSwitch } from '@/components/app-switch';
import { AppButton } from '@/components/app-button';
import { AccountCardSurface } from '@/components/accounts/account-card';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { formStyles } from '@/components/form-styles';
import { groupCardLayout } from '@/components/groups/group-card';
import { ActionIcon } from '@/components/icons/action-icon';
import { IconBadge } from '@/components/icons/icon-badge';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { Account } from '@/models/account';
import { getAccounts, getArchivedAccounts } from '@/repositories/account-repository';
import { bulkShareStorageKey, defaultBulkShareSettings, reconcileBulkShareSettings, type BulkShareSettings, type ShareSelection } from '@/services/personal-account-sharing';

export const EMPTY_SHARE_SELECTION: ShareSelection = {};

export function PersonalAccountsPicker({ groupId, writable, initial, onSaveDraft, onClose, onBusyChange }: {
  groupId?: number; writable: boolean; initial: ShareSelection;
  onSaveDraft: (value: ShareSelection) => void; onClose: () => void; onBusyChange: (value: boolean) => void;
}) {
  const db = useSQLiteContext();
  const colors = useThemeColors();
  const { translations, locale } = useLanguage();
  const labels = translations.sharing;
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const offline = useOffline();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [shares, setShares] = useState<SharedAccount[]>([]);
  const [ready, setReady] = useState(false);
  const [sharesReady, setSharesReady] = useState(groupId === undefined);
  const [showArchived, setShowArchived] = useState(false);
  const [sharedOnly, setSharedOnly] = useState(false);
  const [bulkVisible, setBulkVisible] = useState(false);
  const [error, setError] = useState<string>();
  const permissionBusy = useRef(false);
  const [permissionsAccount, setPermissionsAccount] = useState<Account>();

  const getShares = useCallback(async () => groupId === undefined ? [] : userId
    ? withBudgetSession(userId, async () => (await sharedAccounts(groupId)).filter((share) => String(share.ownerId) === userId))
    : [], [groupId, userId, withBudgetSession]);

  useEffect(() => {
    let active = true;
    void Promise.all([getAccounts(db), getArchivedAccounts(db)]).then(([local, archived]) => {
      if (!active) return;
      setAccounts([...local, ...archived]);
      setReady(true);
    }).catch(() => { if (active) setError(labels.loadError); });
    async function loadAccess() {
      if (groupId !== undefined) {
        const cache = await readGroupCache(db).catch(() => undefined);
        const snapshot = cache?.groups.find(({ source }) => source.group.id === groupId)?.snapshot;
        if (active && snapshot) {
          setShares(snapshot.shares.map(({ account }) => account).filter((account) => String(account.ownerId) === userId));
          setSharesReady(true);
        }
      }
      const current = await getShares();
      if (active) {
        setShares(current);
        setSharesReady(true);
      }
    }
    void loadAccess().catch(() => { if (active) setError(labels.loadError); });
    return () => { active = false; };
  }, [db, getShares, groupId, labels.loadError, userId]);

  async function rememberUnanimousSettings(current: readonly SharedAccount[]) {
    if (!userId || groupId === undefined) return;
    const key = bulkShareStorageKey(userId, groupId);
    const stored = await AsyncStorage.getItem(key);
    const previous = stored ? { ...defaultBulkShareSettings, ...JSON.parse(stored) } as BulkShareSettings : defaultBulkShareSettings;
    const states = accounts.filter(({ archivedAt, serverId }) => !archivedAt && serverId !== null).map(({ syncId }) => {
      const share = current.find((item) => item.accountSyncId === syncId && item.active);
      return { granted: share !== undefined, showBalance: share?.showBalance ?? true,
        revealHistory: share?.revealedAllInCurrentPeriod ?? false };
    });
    await AsyncStorage.setItem(key, JSON.stringify(reconcileBulkShareSettings(previous, states)));
  }

  function isShared(account: Account) {
    return groupId === undefined ? Object.hasOwn(initial, account.syncId)
      : shares.some((share) => share.accountSyncId === account.syncId && share.active);
  }

  const visibleAccounts = sharedOnly ? accounts.filter((account) => !account.archivedAt && isShared(account)) : accounts;

  function renderAccount(account: Account) {
    const selected = isShared(account);
    return (
      <Pressable key={account.syncId} accessibilityRole="button"
        accessibilityState={{ selected }} disabled={!sharesReady} onPress={() => setPermissionsAccount(account)}
        style={({ pressed }) => [groupCardLayout, { opacity: pressed ? 0.75 : 1 }]}>
        <AccountCardSurface />
        <IconBadge kind="account" iconKey={account.iconKey} color={account.iconColor ?? colors.border} size={40} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.textPrimary, fontSize: 16 }}>{account.name}</Text>
          {account.serverId === null && <Text style={{ color: colors.textSecondary }}>{labels.syncFirst}</Text>}
          {account.archivedAt && <Text style={{ color: colors.textSecondary }}>{translations.accounts.accountArchived}</Text>}
        </View>
        <Text style={{ color: colors.textPrimary }}>
          {formatMoney(account.balanceMinor, account.currencyCode, locale)}
        </Text>
        {sharesReady && <ActionIcon name={selected ? 'unlock' : 'lock'}
          color={selected ? colors.accent : colors.textSecondary} size={22} />}
      </Pressable>
    );
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={formStyles.screen}>
        <FormHeader title={labels.title} onBack={onClose} disabled={false} />
        <ScrollView contentContainerStyle={{ padding: 20, gap: 8 }} showsVerticalScrollIndicator={false}>
          {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
          {ready && accounts.length === 0 && <Text style={{ color: colors.textSecondary }}>{labels.empty}</Text>}
          <AppSwitch formLabel label={labels.sharedAccountsOnly} value={sharedOnly}
            onValueChange={setSharedOnly} />
          {visibleAccounts.filter((account) => !account.archivedAt).map(renderAccount)}
          {!sharedOnly && <AppSwitch formLabel label={labels.archivedAccounts} value={showArchived}
            onValueChange={setShowArchived} />}
          {!sharedOnly && showArchived && (visibleAccounts.some(({ archivedAt }) => archivedAt)
            ? visibleAccounts.filter(({ archivedAt }) => archivedAt).map(renderAccount)
            : <Text style={{ color: colors.textSecondary, textAlign: 'center', marginTop: 24, fontSize: 16 }}>
                {translations.accounts.noArchivedAccounts}
              </Text>)}
        </ScrollView>
        <View style={formStyles.actions}>
          <AppButton title={labels.openAllAccounts} nativeGlass rightIcon="unlock"
            disabled={offline || !ready || !sharesReady || !writable || !accounts.some((account) => !account.archivedAt && account.serverId != null)}
            onPress={() => setBulkVisible(true)} />
          <AppButton title={translations.common.back} nativeGlass rightIcon="cancel" onPress={onClose} />
        </View>
        <FormScreen visible={bulkVisible} onBack={() => { if (!permissionBusy.current) setBulkVisible(false); }}>
          {bulkVisible && <BulkAccountPermissions groupId={groupId} writable={writable} accounts={accounts}
            shares={shares} initial={initial} onSaveDraft={onSaveDraft} onShares={setShares}
            onBusyChange={(value) => {
              permissionBusy.current = value;
              onBusyChange(value);
            }}
            onClose={() => setBulkVisible(false)} />}
        </FormScreen>
        <FormScreen visible={permissionsAccount !== undefined}
          onBack={() => { if (!permissionBusy.current) setPermissionsAccount(undefined); }}>
          {permissionsAccount && <AccountPermissionsScreen groupId={groupId}
            accountId={permissionsAccount.serverId ?? undefined} accountName={permissionsAccount.name}
            personalAccount={permissionsAccount}
            onRestored={(restored) => {
              setAccounts((current) => current.map((account) => account.syncId === restored.syncId ? restored : account));
            }}
            share={shares.find((item) => item.accountSyncId === permissionsAccount.syncId)}
            draft={initial[permissionsAccount.syncId]}
            writable={writable}
            onSavedOptions={(choice, updated) => {
              if (groupId === undefined) {
                const next = { ...initial };
                if (choice) next[permissionsAccount.syncId] = choice;
                else delete next[permissionsAccount.syncId];
                onSaveDraft(next);
              }
              if (updated) {
                const current = [...shares.filter((item) => item.id !== updated.id), updated];
                setShares(current);
                void rememberUnanimousSettings(current).catch(() => undefined);
              }
            }}
            onBusyChange={(value) => {
              permissionBusy.current = value;
              onBusyChange(value);
            }}
            onClose={() => setPermissionsAccount(undefined)} />}
        </FormScreen>
      </SafeAreaView>
    </ScreenBackground>
  );
}
