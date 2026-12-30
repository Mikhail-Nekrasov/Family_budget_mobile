import { InfoMessage } from '@/components/info-message';
import { usePendingSave } from '@/hooks/use-pending-save';
import { showAlert } from '@/components/show-alert';
import { useOffline } from '@/hooks/use-offline';
import { OperationPermissionsTable } from '@/components/groups/operation-permissions-table';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getOperationPermissions, groupMembers, setOperationPermissions, sharedAccounts, type GroupMember, type OperationPermissions, type SharedAccount } from '@/api/api-groups';
import { AppButton } from '@/components/app-button';
import { AppSwitch } from '@/components/app-switch';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { formStyles } from '@/components/form-styles';
import { AvatarStack } from '@/components/groups/group-card';
import { ScreenBackground } from '@/components/screen-background';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { Account } from '@/models/account';
import { getExchangeRateSnapshot } from '@/repositories/exchange-rate-repository';
import { getPrimaryCurrency } from '@/repositories/preferences-repository';
import { calculateAccountOverview } from '@/services/account-overview-service';
import { bulkShareStorageKey, defaultBulkShareSettings, reconcileBulkShareSettings, revokePersonalShare, savePersonalShares, type BulkShareSettings, type ShareSelection } from '@/services/personal-account-sharing';
import { formatMoney, getCurrencySymbol } from '@/utils/format-money';
import type { ExchangeRateSnapshot } from '@/models/exchange-rate-snapshot';



export function BulkAccountPermissions({ groupId, writable, accounts, shares, initial, onSaveDraft, onShares, onClose, onBusyChange }: {
  groupId?: number; writable: boolean; accounts: readonly Account[]; shares: readonly SharedAccount[];
  initial: ShareSelection; onSaveDraft: (value: ShareSelection) => void; onShares: (items: SharedAccount[]) => void;
  onClose: () => void; onBusyChange: (value: boolean) => void;
}) {
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const database = useSQLiteContext();
  const offline = useOffline();
  const { locale, translations } = useLanguage();
  const labels = translations.sharing;
  const colors = useThemeColors();
  const { refresh } = useBudgetSyncStatus();
  const eligible = accounts.filter((account) => !account.archivedAt && account.serverId !== null);
  const active = accounts.filter((account) => groupId === undefined ? initial[account.syncId] !== undefined
    : shares.some((share) => share.active && share.accountSyncId === account.syncId));
  const storageKey = userId && groupId !== undefined ? bulkShareStorageKey(userId, groupId) : undefined;
  const [previewBalance, setPreviewBalance] = useState<boolean>();
  const [values, setValues] = useState(defaultBulkShareSettings);
  const touched = useRef(new Set<keyof BulkShareSettings>());
  const [ready, setReady] = useState(false);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [rights, setRights] = useState<OperationPermissions[]>([]);
  const [readyRights, setReadyRights] = useState(groupId === undefined);
  const changedRights = useRef(new Map<number, Set<'ownOperations' | 'otherOperations'>>());
  const commands = useRef(new Map<string, string>());
  const operation = usePendingSave(`permissions:${userId}:${groupId}`);
  const busy = operation.busy;
  const [error, setError] = useState(false);
  const [money, setMoney] = useState<{ currency: string; rates: ExchangeRateSnapshot | null }>({ currency: 'EUR', rates: null });

  const shareState = JSON.stringify(eligible.map(({ syncId, serverId }) => {
    const share = shares.find((item) => item.accountSyncId === syncId && item.active);
    const draft = groupId === undefined ? initial[syncId] : undefined;
    return {
      serverId, granted: Boolean(share ?? draft),
      showBalance: draft?.showBalance ?? share?.showBalance ?? true,
      revealHistory: draft?.revealHistory ?? share?.revealedAllInCurrentPeriod ?? false,
    };
  }));

  useEffect(() => {
    let mounted = true;
    const rows = JSON.parse(shareState) as (BulkShareSettings & { serverId: number })[];
    void (storageKey ? AsyncStorage.getItem(storageKey) : Promise.resolve(null)).then((stored) => {
      if (!mounted || touched.current.size) return;
      const previous = stored ? { ...defaultBulkShareSettings, ...JSON.parse(stored) } as BulkShareSettings : defaultBulkShareSettings;
      setValues(reconcileBulkShareSettings(previous, rows));
      setReady(true);
    }).catch(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, [shareState, storageKey]);

  useEffect(() => {
    let mounted = true;
    void Promise.all([getPrimaryCurrency(database), getExchangeRateSnapshot(database)]).then(([currency, rates]) => {
      if (mounted) setMoney({ currency, rates });
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, [database]);

  useEffect(() => {
    if (!userId || groupId === undefined) return;
    let mounted = true;
    const rows = JSON.parse(shareState) as (BulkShareSettings & { serverId: number })[];
    void withBudgetSession(userId, async () => {
      const people = await groupMembers(groupId);
      const assigned = await Promise.all(rows.filter((row) => row.granted)
        .map(({ serverId }) => getOperationPermissions(groupId, serverId)));
      return { people, assigned };
    }).then(({ people, assigned }) => {
      if (!mounted) return;
      setMembers(people.filter((member) => String(member.userId) !== userId));
      setRights((current) => people.map(({ userId }) => {
        const previous = current.find((row) => row.userId === userId);
        const changed = changedRights.current.get(userId);
        return {
          userId,
          ownOperations: changed?.has('ownOperations') && previous ? previous.ownOperations
            : assigned.length > 0 && assigned.every((rows) => rows.some((row) => row.userId === userId && row.ownOperations)),
          otherOperations: changed?.has('otherOperations') && previous ? previous.otherOperations
            : assigned.length > 0 && assigned.every((rows) => rows.some((row) => row.userId === userId && row.otherOperations)),
        };
      }));
      setReadyRights(true);
    }).catch(() => { if (mounted) setError(true); });
    return () => { mounted = false; };
  }, [groupId, shareState, userId, withBudgetSession]);

  function change(key: keyof BulkShareSettings, value: boolean) {
    touched.current.add(key);
    if (key === 'showBalance') setPreviewBalance(value);
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    if (busy || !ready || !writable || !userId) return;
    const task = operation.begin();
    if (!task) return;
    onBusyChange(true);
    setError(false);
    try {
      if (groupId === undefined) {
        const next = { ...initial };
        for (const account of eligible) {
          const prior = next[account.syncId];
          const grant = touched.current.has('granted') ? values.granted : Boolean(prior);
          if (!grant) delete next[account.syncId];
          else next[account.syncId] = {
            showBalance: touched.current.has('showBalance') ? values.showBalance : prior?.showBalance ?? values.showBalance,
            revealHistory: prior?.revealHistory === true || (touched.current.has('revealHistory') ? values.revealHistory : prior?.revealHistory ?? values.revealHistory),
          };
        }
        onSaveDraft(next);
      } else {
        const result = await withBudgetSession(userId, async (headers) => {
          const owned = async () => (await sharedAccounts(groupId)).filter((share) => String(share.ownerId) === userId);
          const current = await owned();
          const desired: Record<string, ShareSelection[string]> = {};
          let failed = false;
          if (touched.current.has('granted') && !values.granted) {
            for (const share of current.filter(({ active }) => active)) {
              try { await revokePersonalShare(groupId, share.id, headers, commands.current); }
              catch { failed = true; }
            }
          }
          for (const account of eligible) {
            const previous = current.find((share) => share.accountSyncId === account.syncId);
            const grant = touched.current.has('granted') ? values.granted : previous?.active === true;
            if (grant) {
              desired[account.syncId] = {
                showBalance: touched.current.has('showBalance') ? values.showBalance : previous?.showBalance ?? values.showBalance,
                revealHistory: previous?.active && previous.revealedAllInCurrentPeriod
                  || (touched.current.has('revealHistory') ? values.revealHistory : previous?.active ? false : values.revealHistory),
              };
            }
          }
          if ((await savePersonalShares(groupId, userId, eligible, desired, headers, commands.current)).length) failed = true;
          if (changedRights.current.size) {
            for (const share of await owned()) {
              if (!share.active || share.accountId == null || !Object.hasOwn(desired, share.accountSyncId)) continue;
              const accountId = share.accountId;
              try {
                const currentRights = await getOperationPermissions(groupId, accountId);
                for (const row of currentRights) {
                  const fields = changedRights.current.get(row.userId);
                  const requested = rights.find((right) => right.userId === row.userId);
                  if (!fields || !requested) continue;
                  const next = { ...row };
                  for (const field of fields) next[field] = requested[field];
                  await setOperationPermissions(groupId, accountId, next, headers);
                }
              } catch { failed = true; }
            }
          }
          return { shares: await owned(), failed };
        });
        onShares(result.shares);
        refresh();
        if (result.failed) { setError(true); return; }
      }
      if (storageKey) await AsyncStorage.setItem(storageKey, JSON.stringify(values));
      if (task.visible()) onClose();
    } catch {
      setError(true);
    } finally {
      task.finish();
      onBusyChange(false);
    }
  }

  function confirmSave() {
    if (touched.current.has('granted') && !values.granted && active.length) {
      showAlert(labels.confirmRevoke, labels.closeWarning, [
        { text: translations.common.cancel, style: 'cancel' },
        { text: translations.common.confirmAction, style: 'destructive', onPress: () => { void save(); } },
      ]);
    } else if (touched.current.has('granted') && values.granted && values.revealHistory
        && !touched.current.has('revealHistory') && eligible.some((account) => !active.includes(account))) {
      showAlert(labels.confirmReveal, labels.historyWarning, [
        { text: translations.common.cancel, style: 'cancel' },
        { text: translations.common.confirmAction, onPress: () => { void save(); } },
      ]);
    } else void save();
  }

  const hasHiddenBalance = active.some(({ syncId }) => groupId === undefined ? !initial[syncId]?.showBalance
    : shares.some((share) => share.accountSyncId === syncId && share.active && share.showBalance === false));
  const hidden = previewBalance === undefined ? !values.showBalance || hasHiddenBalance : !previewBalance;
  const total = calculateAccountOverview(eligible, money.currency, money.rates).allTotal;
  const preview = accounts.filter((account) => !account.archivedAt).slice(0, 3);
  const surface = { backgroundColor: colors.surface, borderRadius: 16, padding: 12 };
  const blockSwitch = (key: keyof BulkShareSettings, label: string) => (
    <View style={surface}>
      <AppSwitch formLabel label={label} value={values[key]} disabled={offline || busy || !ready || !writable || (key !== 'granted' && !values.granted)}
        onValueChange={(value) => {
          if (key === 'revealHistory' && value) {
            showAlert(labels.confirmReveal, labels.historyWarning, [
              { text: translations.common.cancel, style: 'cancel' },
              { text: translations.common.confirmAction, onPress: () => change(key, true) },
            ]);
          } else change(key, value);
        }} />
    </View>
  );

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={formStyles.screen}>
        <FormHeader title={labels.allAccountPermissions} onBack={() => { operation.detach(); onBusyChange(false); onClose(); }} disabled={false} />
        <ScrollView contentContainerStyle={formStyles.content}>
          <View style={[surface, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
            <AvatarStack names={preview.map(({ name }) => name)} icons={preview.map(({ iconKey }) => iconKey)}
              iconColors={preview.map(({ iconColor }) => iconColor)} />
            <Text style={{ flex: 1, color: colors.textPrimary }}>{labels.allAccounts}</Text>
            <Text style={{ color: colors.textPrimary }}>{hidden ? `****** ${getCurrencySymbol(money.currency)}`
              : total === null ? '—' : formatMoney(total, money.currency, locale)}</Text>
          </View>
          {blockSwitch('granted', labels.allowAllAccounts)}
          {blockSwitch('showBalance', labels.showAllBalances)}
          {blockSwitch('revealHistory', labels.revealAllHistories)}
          {groupId !== undefined && values.granted && (
            <OperationPermissionsTable ready={readyRights} members={members} permissions={rights}
              disabled={() => offline || busy || !writable}
              onChange={(row, field, value) => {
                const fields = changedRights.current.get(row.userId) ?? new Set();
                fields.add(field);
                changedRights.current.set(row.userId, fields);
                setRights((current) => current.map((item) => item.userId === row.userId ? { ...item, [field]: value } : item));
              }} />
          )}
          {error && <InfoMessage tone="error">{labels.saveError}</InfoMessage>}
        </ScrollView>
        <View style={formStyles.actions}>
          <AppButton title={translations.common.save} nativeGlass variant="primary" rightIcon="check"
            disabled={offline || busy || !ready || !writable || eligible.length === 0} loading={busy} onPress={confirmSave} />
          <AppButton title={translations.common.cancel} nativeGlass rightIcon="cancel" disabled={busy} onPress={onClose} />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}
