import { InfoMessage } from '@/components/info-message';
import { usePendingSave } from '@/hooks/use-pending-save';
import { showAlert } from '@/components/show-alert';
import { useOffline } from '@/hooks/use-offline';
import { useSQLiteContext } from 'expo-sqlite';
import { restoreAccount } from '@/repositories/account-repository';
import { playCompletionFeedback } from '@/utils/haptic-feedback';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { OperationPermissionsTable } from '@/components/groups/operation-permissions-table';
import type { ShareSelection } from '@/services/personal-account-sharing';
import { AppButton } from '@/components/app-button';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { closePersonalShare, getGroup, getOperationPermissions, groupMembers, openPersonalShare, saveSharedBalanceVisibility, setOperationPermissions, type Group, type GroupMember, type OperationPermissions, type SharedAccount } from '@/api/api-groups';
import { IconBadge } from '@/components/icons/icon-badge';
import type { Account } from '@/models/account';
import { formatMoney, getCurrencySymbol } from '@/utils/format-money';
import { AppSwitch } from '@/components/app-switch';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { formStyles } from '@/components/form-styles';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export function AccountPermissionsScreen({ groupId, accountId, accountName, includeCurrentUser = false, onClose, onBusyChange,
  personalAccount, share, draft, writable = true, onSavedOptions, onRestored }: {
  groupId?: number; accountId?: number; accountName: string; includeCurrentUser?: boolean;
  personalAccount?: Account; share?: SharedAccount; draft?: ShareSelection[string]; writable?: boolean;
  onRestored?: (account: Account) => void;
  onSavedOptions?: (choice?: ShareSelection[string], updated?: SharedAccount) => void;
  onClose: () => void; onBusyChange: (value: boolean) => void;
}) {
  const db = useSQLiteContext();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const offline = useOffline();
  const { locale, translations } = useLanguage();
  const colors = useThemeColors();
  const [mode, setMode] = useState<Group['mode']>();
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [permissions, setPermissions] = useState<OperationPermissions[]>([]);
  const baseline = useRef<OperationPermissions[]>([]);
  const { refresh } = useBudgetSyncStatus();
  const actualShare = useRef(share);
  const [initiallyShared] = useState(share?.active === true);
  const accessGranted = share?.accessGranted ?? share?.active ?? false;
  const [granted, setGranted] = useState(accessGranted || draft !== undefined);
  const [draftHistory, setDraftHistory] = useState(draft?.revealHistory ?? (share?.active && share.revealedAllInCurrentPeriod) ?? false);
  const [draftBalance, setDraftBalance] = useState(draft?.showBalance ?? share?.showBalance ?? true);
  const [ready, setReady] = useState(groupId === undefined);
  const canOpen = writable && !personalAccount?.archivedAt && accountId !== undefined;
  const commands = useRef(new Map<string, string>());
  const [error, setError] = useState(false);
  const operation = usePendingSave(`permissions:${userId}:${groupId}`);
  const busy = operation.busy;
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (!userId || groupId === undefined || accountId === undefined) return;
    let active = true;
    void withBudgetSession(userId, () => Promise.all([
      groupMembers(groupId), personalAccount && !initiallyShared ? Promise.resolve(undefined) : getOperationPermissions(groupId, accountId), getGroup(groupId),
    ])).then(([people, rights, group]) => {
      if (!active) return;
      setMode(group.mode);
      setMembers(people);
      baseline.current = rights ?? people.map((member) => ({
        userId: member.userId, ownOperations: false, otherOperations: false,
      }));
      setPermissions(baseline.current);
      setReady(true);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [accountId, groupId, userId, withBudgetSession, personalAccount, initiallyShared]);

  function change(previous: OperationPermissions, key: 'ownOperations' | 'otherOperations', value: boolean) {
    setPermissions((current) => current.map((item) => item.userId === previous.userId ? { ...item, [key]: value } : item));
  }

  async function save() {
    if (busy || !ready || (groupId !== undefined && !userId)) return;
    const task = operation.begin();
    if (!task) return;
    onBusyChange(true);
    setError(false);
    try {
      const choice = granted ? { revealHistory: draftHistory, showBalance: draftBalance } : undefined;
      if (userId && groupId !== undefined && accountId !== undefined) {
        await withBudgetSession(userId, async (headers) => {
          const previous = actualShare.current;
          if (personalAccount) {
            if (!granted) {
              if (previous && (previous.accessGranted ?? previous.active)) {
                const key = `close:${previous.id}`;
                const command = commands.current.get(key) ?? randomUUID();
                commands.current.set(key, command);
                actualShare.current = await closePersonalShare(groupId, previous.id, command, headers);
              }
              return;
            }
            if (previous?.accessGranted && !previous.active) return;
            if (!previous?.active || (draftHistory && !previous.revealedAllInCurrentPeriod)) {
              const key = JSON.stringify([previous?.version, draftHistory, draftBalance]);
              const command = commands.current.get(key) ?? randomUUID();
              commands.current.set(key, command);
              actualShare.current = await openPersonalShare(groupId, accountId, command, previous?.version ?? null,
                draftHistory, draftBalance, headers);
            } else if (draftBalance !== (previous.showBalance ?? true)) {
              actualShare.current = await saveSharedBalanceVisibility(groupId, previous.id, draftBalance, headers);
            }
          }
          for (const rights of permissions) {
            const previous = baseline.current.find(({ userId }) => userId === rights.userId);
            if (!previous || (previous.ownOperations === rights.ownOperations && previous.otherOperations === rights.otherOperations)) continue;
            const saved = await setOperationPermissions(groupId, accountId, rights, headers);
            baseline.current = baseline.current.map((row) => row.userId === saved.userId ? saved : row);
          }
        });
        refresh();
      }
      onSavedOptions?.(choice, actualShare.current);
      if (task.visible()) onClose();
    } catch {
      if (actualShare.current !== share) {
        onSavedOptions?.(undefined, actualShare.current);
        refresh();
      }
      setError(true);
    } finally {
      task.finish();
      onBusyChange(false);
    }
  }

  async function restore() {
    if (!personalAccount?.archivedAt || !onRestored || busy) return;
    const task = operation.begin();
    if (!task) return;
    setRestoring(true);
    onBusyChange(true);
    try {
      await restoreAccount(db, personalAccount.syncId);
      onRestored({ ...personalAccount, archivedAt: null });
    } catch {
      if (task.visible()) showAlert(translations.common.error, translations.accounts.accountActionError);
      return;
    } finally {
      task.finish();
      setRestoring(false);
      onBusyChange(false);
    }
    if (task.visible()) { playCompletionFeedback(); onClose(); }
  }

  function confirmSave() {
    if (personalAccount && (actualShare.current?.accessGranted ?? actualShare.current?.active) && !granted) {
      showAlert(translations.sharing.confirmRevoke, translations.sharing.closeWarning, [
        { text: translations.common.cancel, style: 'cancel' },
        { text: translations.common.confirmAction, style: 'destructive', onPress: () => { void save(); } },
      ]);
    } else {
      void save();
    }
  }

  function toggleHistory(value: boolean) {
    if (!value) {
      setDraftHistory(false);
      return;
    }
    showAlert(translations.sharing.confirmReveal, translations.sharing.historyWarning, [
      { text: translations.common.cancel, style: 'cancel' },
      { text: translations.common.confirmAction, onPress: () => setDraftHistory(true) },
    ]);
  }

  const labels = translations.sharing;
  const surface = { backgroundColor: colors.surface, borderRadius: 16, padding: 12 };

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={formStyles.screen}>
        <FormHeader title={labels.accountPermissions(accountName)} onBack={() => { operation.detach(); onBusyChange(false); onClose(); }} disabled={false} />
        <ScrollView contentContainerStyle={formStyles.content}>
          {personalAccount && <>
            <View style={[formStyles.input, { backgroundColor: colors.surface, borderColor: colors.border,
              flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
              <IconBadge kind="account" iconKey={personalAccount.iconKey} color={personalAccount.iconColor ?? colors.border} size={40} />
              <Text style={{ flex: 1, color: colors.textPrimary }}>{accountName}</Text>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: colors.textPrimary }}>{draftBalance ? formatMoney(personalAccount.balanceMinor, personalAccount.currencyCode, locale)
                  : `****** ${getCurrencySymbol(personalAccount.currencyCode)}`}</Text>
              </View>
            </View>
            <View style={surface}>
              <AppSwitch formLabel label={labels.allowGroupAccountAccess} value={granted}
                disabled={offline || busy || !ready || (!canOpen && !accessGranted)}
                onValueChange={setGranted} />
            </View>
            <View style={surface}>
              <AppSwitch formLabel label={labels.showBalance} value={draftBalance}
                disabled={offline || busy || !granted || !canOpen || (share?.active === true && mode !== 'ACTIVE' && !draftBalance)}
                onValueChange={setDraftBalance} />
            </View>
            <View style={surface}>
              <AppSwitch formLabel label={labels.history} value={draftHistory}
                disabled={offline || busy || !granted || !canOpen || (share?.active === true && share.revealedAllInCurrentPeriod)}
                onValueChange={toggleHistory} />
            </View>
          </>}
          {error && <InfoMessage tone="error">{translations.groups.permissionsError}</InfoMessage>}
          {(granted || !personalAccount) && groupId !== undefined && (
            <OperationPermissionsTable ready={ready} permissions={permissions}
              members={members.filter((member) => includeCurrentUser || String(member.userId) !== userId)}
              disabled={(rights, field) => offline || busy || personalAccount?.archivedAt != null || mode === 'ARCHIVED' || (mode !== 'ACTIVE' && !rights[field])}
              onChange={change} />
          )}
        </ScrollView>
        <View style={formStyles.actions}>
          <AppButton title={translations.common.save} nativeGlass variant="primary" rightIcon="check"
            disabled={offline || busy || !ready} loading={busy && !restoring} onPress={confirmSave} />
          {!!personalAccount?.archivedAt && onRestored && (
            <AppButton title={translations.accounts.restoreAccount} nativeGlass rightIcon="restore"
              disabled={offline || busy} loading={restoring} onPress={() => { void restore(); }} />
          )}
          <AppButton title={translations.common.cancel} nativeGlass rightIcon="cancel" disabled={busy} onPress={onClose} />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}
