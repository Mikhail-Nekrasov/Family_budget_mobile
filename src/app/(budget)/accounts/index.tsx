import { useOffline } from '@/hooks/use-offline';
import { type OperationPermissions, type SharedAccount } from '@/api/api-groups';
import { displayedAccount, SharedAccountDetails } from '@/components/accounts/shared-account-details';
import { AppSwitch } from '@/components/app-switch';
import { useBudgetAuth } from '@/components/budget-auth';
import { useBudgetDataRevision } from '@/hooks/use-budget-download-revision';
import { readGroupCache } from '@/services/group-snapshot-cache';
import { getCurrencySymbol } from '@/utils/format-money';
import { FormScreen } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import ReorderableList, {
  useReorderableDrag,
} from 'react-native-reorderable-list';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { AccountCard } from '@/components/accounts/account-card';
import { AccountForm } from '@/components/accounts/account-form';
import { AccountTransferList } from '@/components/accounts/account-transfer-list';
import { AppButton } from '@/components/app-button';
import { ScreenBackground } from '@/components/screen-background';
import { ScreenTabs } from '@/components/screen-tabs';
import {
  StartupEmptyLayout,
  startupPreloadEnabled,
  useStartupScreenLayout,
} from '@/components/startup-layout';
import { TransferForm, type TransferSelection } from '@/components/transfers/transfer-form';
import { useFocusedList } from '@/hooks/use-focused-list';
import { useReorderDraft } from '@/hooks/use-reorder-draft';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import { getAccounts, getArchivedAccounts, saveAccountOrder } from '@/repositories/account-repository';

type SharedAccountItem = { groupId: number; share: SharedAccount; rights?: OperationPermissions };

type ReorderableAccountCardProps = {
  account: Account;
  locale: string;
  onPress: () => void;
  onLayout?: () => void;
  canReorder: boolean;
};

function ReorderableAccountCard({
  account,
  locale,
  onPress,
  onLayout,
  canReorder,
}: ReorderableAccountCardProps) {
  const drag = useReorderableDrag();

  return (
    <AccountCard
      account={account}
      locale={locale}
      onPress={onPress}
      onLayout={onLayout}
      onLongPress={canReorder ? drag : undefined}
    />
  );
}

export default function AccountsScreen() {
  const database = useSQLiteContext();
  const { locale, translations } = useLanguage();

  const { user } = useBudgetAuth();
  const revision = useBudgetDataRevision();
  const offline = useOffline();
  const [showShared, setShowShared] = useState(false);
  const [sharedAccounts, setSharedAccounts] = useState<SharedAccountItem[]>([]);
  const [selectedShared, setSelectedShared] = useState<SharedAccountItem | null>(null);
  useEffect(() => {
    if (!showShared || !user) return;
    let active = true;
    void readGroupCache(database).then((cache) => {
      if (!active) return;
      const unique = new Map<string, SharedAccountItem>();
      for (const { source, snapshot, options } of cache?.groups ?? []) {
        if (source.group.mode === 'ARCHIVED') continue;
        for (const { account: share } of snapshot?.shares ?? []) {
          if (!share.active || share.display?.archivedAt || String(share.ownerId) === user.userId) continue;
          const previous = unique.get(share.accountSyncId);
          if (previous?.share.balanceVisible || (previous && !share.balanceVisible)) continue;
          unique.set(share.accountSyncId, { groupId: source.group.id, share, rights: options?.[share.id]?.permissions });
        }
      }
      setSharedAccounts([...unique.values()]);
    }).catch(() => { if (__DEV__) console.warn('Failed to load shared accounts'); });
    return () => { active = false; };
  }, [database, revision, showShared, user]);

  const [createVisible, setCreateVisible] = useState(false);
  const [editingAccount, setEditingAccount] =
    useState<Account | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [transfer, setTransfer] = useState<TransferSelection | null>(null);
  const transferVisible = transfer !== null;
  const transferSaving = useRef(false);
  const colors = useThemeColors();

  const { draftRows, saving: savingOrder, begin: beginReordering,
    move: moveAccount, finish: finishReordering, cancel: cancelReordering } = useReorderDraft<Account>({
    save: (rows) => saveAccountOrder(database, rows.map(({ syncId }) => syncId)),
    onSaved: (rows) => setAccounts(rows),
    onError: () => {
      if (__DEV__) console.warn('Failed to save account order');
      Alert.alert(translations.common.error, translations.accounts.saveAccountOrderError);
    },
  });
  const reorderMode = draftRows !== null;

  const loadAccounts = useCallback(
    (tab: 'active' | 'archived') =>
      tab === 'archived' ? getArchivedAccounts(database) : getAccounts(database),
    [database],
  );

  const { rows: accounts, status, setRows: setAccounts } = useFocusedList(
    showArchived ? 'archived' : 'active',
    loadAccounts,
    createVisible || transferVisible || reorderMode,
    startupPreloadEnabled,
  );
  const markStartupLayout = useStartupScreenLayout('accounts', status !== 'loading');

  const activeAccountsReady = !showArchived && !savingOrder && status === 'ready';
  const hasTransferAccounts = status === 'ready' && accounts.length >= 2;
  const canTransfer = !showArchived && hasTransferAccounts;
  const emptyList = status === 'loading' ? (
    <ActivityIndicator
      accessibilityLabel={translations.common.loading}
      color={colors.textPrimary}
      style={styles.loading}
    />
  ) : (
    <Text style={[styles.message, { color: colors.textSecondary }]}>
      {status === 'error'
        ? translations.accounts.loadAccountsError
        : showArchived ? translations.accounts.noArchivedAccounts : translations.accounts.noAccounts}
    </Text>
  );

  function openAccount(account: Account) {
    if (savingOrder || reorderMode) return;
    setEditingAccount(account);
    setCreateVisible(true);
  }

  return (
    <ScreenBackground>
      <SafeAreaView
        edges={['left', 'right', 'bottom']}
        style={styles.screen}
      >
        <View style={styles.toolbar}>
          <AppButton
            title={translations.accounts.newAccount}
            nativeGlass
            rightSymbol="＋"
            disabled={showArchived || reorderMode || savingOrder}
            onPress={() => {
              if (savingOrder || reorderMode) return;
              setEditingAccount(null);
              setCreateVisible(true);
            }}
          />
          <View style={styles.accountTabs}>
            <ScreenTabs
              options={[
                {
                  value: 'active',
                  label: translations.accounts.activeAccounts,
                },
                {
                  value: 'archived',
                  label: translations.accounts.archivedAccounts,
                },
              ]}
              value={showArchived ? 'archived' : 'active'}
              onChange={(value) => {
                if (!savingOrder) {
                  cancelReordering();
                  setShowArchived(value === 'archived');
                }
              }}
            />
          </View>
        </View>
        {reorderMode ? (
          <ReorderableList
            data={draftRows ?? accounts}
            keyExtractor={(account) => account.syncId}
            contentContainerStyle={styles.content}
            ListEmptyComponent={emptyList}
            dragEnabled={activeAccountsReady && hasTransferAccounts}
            onReorder={({ from, to }) => moveAccount(from, to)}
            renderItem={({ item, index }) => (
              <ReorderableAccountCard
                onLayout={index === 0 ? markStartupLayout : undefined}
                account={item}
                locale={locale}
                canReorder={activeAccountsReady && hasTransferAccounts}
                onPress={() => openAccount(item)}
              />
            )}
          />
        ) : (
          <AccountTransferList
            accounts={accounts}
            locale={locale}
            enabled={activeAccountsReady && canTransfer && !createVisible && !transferVisible}
            empty={emptyList}
            footer={showArchived ? undefined : (
              <View style={{ gap: 8, paddingTop: 12 }}>
                <AppSwitch formLabel label={translations.accounts.showSharedAccounts}
                  value={showShared && !offline} disabled={offline} onValueChange={setShowShared} />
                {showShared && !offline && sharedAccounts.map((item) => {
                  const { account, hidden } = displayedAccount(item.share);
                  return <AccountCard key={account.syncId}
                    account={{ ...account, name: `${account.name} (${item.share.ownerUsername})` }}
                    locale={locale} balanceLabel={hidden ? `****** ${getCurrencySymbol(account.currencyCode)}` : undefined}
                    onPress={() => setSelectedShared(item)} />;
                })}
              </View>
            )}
            contentStyle={styles.content}
            onOpen={openAccount}
            onFirstCardLayout={markStartupLayout}
            onTransfer={(fromId, toId) => {
              if (
                !canTransfer || createVisible || transferVisible ||
                !accounts.some((account) => account.syncId === fromId) ||
                !accounts.some((account) => account.syncId === toId)
              ) {
                return;
              }
              setTransfer({ fromId, toId });
            }}
          />
        )}
        {!accounts.length && <StartupEmptyLayout onLayout={markStartupLayout} />}
        {!showArchived && (
          <View style={styles.footer}>
            <View style={styles.transferActions}>
              <AppButton
                title={translations.transfers.transferHistory}
                nativeGlass
                rightIcon="list"
                iconOnly
                disabled={reorderMode}
                onPress={() => router.push('/accounts/transfer-history')}
              />
              <View style={styles.transferAction}>
                <AppButton
                  title={translations.transfers.newTransfer}
                  nativeGlass
                  rightSymbol="⇄"
                  disabled={!canTransfer || reorderMode}
                  titleOffsetX={-28}
                  onPress={() => {
                    if (!savingOrder) setTransfer({ fromId: null, toId: null });
                  }}
                />
              </View>
            </View>
            {hasTransferAccounts && (
              <AppButton
                title={reorderMode ? translations.common.finishReordering : translations.common.reorder}
                nativeGlass
                rightIcon={reorderMode ? 'check' : undefined}
                keepTitleCentered
                disabled={savingOrder}
                loading={savingOrder}
                onPress={() => {
                  if (reorderMode) void finishReordering();
                  else beginReordering(accounts);
                }}
              />
            )}
          </View>
        )}
        <FormScreen
          visible={transferVisible}
          onBack={() => {
            if (!transferSaving.current) setTransfer(null);
          }}
        >
          {transfer && (
            <SafeAreaProvider>
              <TransferForm
                accounts={accounts}
                initialSelection={transfer}
                onSavingChange={(saving) => { transferSaving.current = saving; }}
                onSaved={() => setTransfer(null)}
                onCancel={() => setTransfer(null)}
              />
            </SafeAreaProvider>
          )}
        </FormScreen>
        <FormScreen
          visible={createVisible}
          onBack={() => setCreateVisible(false)}
        >
          {createVisible && (
            <SafeAreaProvider>
              <AccountForm
                account={editingAccount ?? undefined}
                onSaved={() => setCreateVisible(false)}
                onCancel={() => setCreateVisible(false)}
              />
            </SafeAreaProvider>
          )}
        </FormScreen>
        <FormScreen visible={selectedShared !== null} onBack={() => setSelectedShared(null)}>
          {selectedShared && <SafeAreaProvider>
            <SharedAccountDetails groupId={selectedShared.groupId} share={selectedShared.share}
              rights={selectedShared.rights} onClose={() => setSelectedShared(null)}
              onDisplaySaved={(display) => setSharedAccounts((current) => current.flatMap((item) => (
                item.share.accountSyncId !== selectedShared.share.accountSyncId ? [item]
                  : display.archivedAt ? [] : [{ ...item, share: { ...item.share, display } }]
              )))} />
          </SafeAreaProvider>}
        </FormScreen>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  transferActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  transferAction: {
    flex: 1,
    minWidth: 0,
  },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8, gap: 8 },
  content: {
    padding: 20,
    gap: 4,
  },
  account: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    padding: 16,
    borderRadius: 16,
  },
  accountName: {
    flex: 1,
    fontSize: 17,
    fontWeight: '600',
  },
  balance: {
    fontSize: 17,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  loading: {
    marginTop: 24,
  },
  message: {
    marginTop: 24,
    textAlign: 'center',
    fontSize: 16,
  },
  toolbar: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  accountIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountTabs: {
    flexDirection: 'row',
    marginTop: 12,
  },
  accountTab: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  accountTabText: {
    fontSize: 15,
    fontWeight: '600',
  },
});