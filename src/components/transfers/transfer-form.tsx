import { showAlert } from '@/components/show-alert';
import { correctRetained } from '@/services/retained-operation';
import { useOffline } from '@/hooks/use-offline';
import { randomUUID } from 'expo-crypto';
import { useBudgetAuth } from '@/components/budget-auth';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { writeOnlineTransfer } from '@/api/api-transfer-mutations';
import { readTransferAccountOptions } from '@/services/transfer-account-options';
import { summaryBounds } from '@/services/group-summary-data';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { FormHeader } from '@/components/form-header';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect } from '@/components/accounts/account-select';
import { AppButton } from '@/components/app-button';
import { EntryDateTime } from '@/components/entries/entry-date-time';
import { FieldError } from '@/components/field-error';
import { ScreenBackground } from '@/components/screen-background';
import { useDismissOnOutsideTap } from '@/hooks/use-dismiss-on-outside-tap';
import { useFormErrors } from '@/hooks/use-form-errors';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import type { TransferHistoryItem } from '@/models/transfer';
import { createTransfer, deleteTransfer, updateTransfer } from '@/repositories/transfer-repository';
import { convertAmountAtRate } from '@/services/currency-conversion-service';
import { buildRateListRows, readRateList } from '@/services/exchange-rate-list-service';
import { isEntryDateAllowed, MIN_PERIOD_YEAR } from '@/utils/entry-period';
import { formatAmountInput, initialAmountCaret, stripAmountGrouping } from '@/utils/format-amount-input';
import { playCompletionFeedback } from '@/utils/haptic-feedback';
import { currencyFractionDigits, parseAmountToMinor, rateFromAmounts } from '@/utils/money';

export type TransferSelection = { fromId: string | null; toId: string | null };

type Props = {
  accounts: readonly Account[];
  initialSelection: TransferSelection;
  transfer?: TransferHistoryItem;
  onSavingChange: (saving: boolean) => void;
  onSaved: (deletedSyncId?: string) => void | Promise<void>;
  onCancel: () => void;
};

function parseTransferAmount(value: string, currency: string) {
  const amount = parseAmountToMinor(value, currencyFractionDigits(currency));
  return amount !== null && amount > 0 ? amount : null;
}

function parseRate(value: string): number | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(normalized)) return null;
  const rate = Number(normalized);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

function formatRate(value: number): string {
  // Keep the editable value as plain decimal text, even for very small rates.
  return new Intl.NumberFormat('en', {
    useGrouping: false,
    maximumSignificantDigits: 12,
  }).format(value);
}

function formatMinorForInput(value: number, currency: string): string {
  const digits = currencyFractionDigits(currency);
  const text = String(value).padStart(digits + 1, '0');
  return digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

export function TransferForm({ accounts: personalAccounts, initialSelection, transfer, onSavingChange, onSaved, onCancel }: Props) {
  const retained = transfer?.retained;
  const { translations } = useLanguage();
  const bottomInset = useSafeAreaInsets().bottom;
  const database = useSQLiteContext();
  const offline = useOffline();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const { refresh } = useBudgetSyncStatus();
  const userId = needsSignIn ? undefined : user?.userId;
  const [groupOptions, setGroupOptions] = useState<Awaited<ReturnType<typeof readTransferAccountOptions>>>();
  const [newTransferId] = useState(randomUUID);
  const onlineCommands = useRef(new Map<string, { id: string; occurredAt: string }>());
  useEffect(() => {
    if (!userId || transfer?.retained) return;
    let active = true;
    void readTransferAccountOptions(database, userId, transfer)
      .then((options) => { if (active) setGroupOptions(options); }).catch(() => undefined);
    return () => { active = false; };
  }, [database, transfer, userId]);

  const groupScope = transfer?.groupScope;
  const groups = [...(groupOptions?.byGroup ?? [])].filter(([id]) => !groupScope || id === groupScope.groupId);
  const personalIds = new Set(personalAccounts.map(({ syncId }) => syncId));
  const accountOptions = new Map((groupScope?.entryId == null ? personalAccounts : []).map((account) => [account.syncId, account]));
  if (!transfer || groupScope) {
    for (const [, group] of groups) {
      for (const account of group.accounts) {
        if (groupScope?.entryId != null && !group.ownedIds.has(account.syncId)) continue;
        accountOptions.set(account.syncId, account);
      }
    }
  }
  const participant = transfer?.participant;
  if ((participant || retained) && transfer) {
    if (retained) accountOptions.clear();
    const sides = [
      { syncId: transfer.fromAccountSyncId, serverId: participant?.sourceId ?? null, name: transfer.fromName || translations.sharing.privateAccount,
        iconKey: transfer.fromIconKey, iconColor: transfer.fromIconColor, currencyCode: transfer.sourceCurrencyCode,
        archivedAt: transfer.fromArchivedAt },
      { syncId: transfer.toAccountSyncId, serverId: participant?.targetId ?? null, name: transfer.toName || translations.sharing.privateAccount,
        iconKey: transfer.toIconKey, iconColor: transfer.toIconColor, currencyCode: transfer.targetCurrencyCode,
        archivedAt: transfer.toArchivedAt },
    ];
    for (const side of sides) {
      if (!accountOptions.has(side.syncId)) accountOptions.set(side.syncId, { ...side, balanceVisible: retained ? false : undefined,
        serverVersion: null, description: null, balanceMinor: 0, openingBalanceMinor: 0, isHidden: 0 });
    }
  }
  const accounts = [...accountOptions.values()];
  const participantReadOnly = participant != null && !participant.canEdit;
  const offlineAccounts = offline ? new Set(accounts.filter(({ syncId }) => !personalIds.has(syncId)).map(({ syncId }) => syncId)) : undefined;
  const groupEditable = !groupScope || (accountOptions.has(transfer!.fromAccountSyncId)
    && accountOptions.has(transfer!.toAccountSyncId));

  const colors = useThemeColors();
  const [selection, setSelection] = useState(initialSelection);
  const [expanded, setExpanded] = useState<keyof TransferSelection | null>(null);
  const [amount, setAmount] = useState(() => transfer
    ? formatMinorForInput(retained && retained.amount == null ? transfer.targetAmountMinor : transfer.amountMinor, transfer.sourceCurrencyCode)
    : '');
  const [quote, setQuote] = useState<{ field: 'target' | 'rate'; value: string }>(() => ({
    field: 'target',
    value: transfer ? formatMinorForInput(transfer.targetAmountMinor, transfer.targetCurrencyCode) : '',
  }));
  // Place the caret before the decimal separator once per field when editing.
  // Release controlled selection immediately so subsequent taps work normally.
  const [amountCaret, setAmountCaret] = useState<{ start: number; end: number }>();
  const [targetCaret, setTargetCaret] = useState<{ start: number; end: number }>();
  const [rateCaret, setRateCaret] = useState<{ start: number; end: number }>();
  const initialCaretPlaced = useRef({ amount: false, target: false, rate: false });

  useEffect(() => {
    if (!amountCaret && !targetCaret && !rateCaret) return;
    const frame = requestAnimationFrame(() => {
      setAmountCaret(undefined);
      setTargetCaret(undefined);
      setRateCaret(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [amountCaret, targetCaret, rateCaret]);

  function placeInitialCaret(field: 'amount' | 'target' | 'rate', value: string) {
    if (!transfer || initialCaretPlaced.current[field]) return;
    initialCaretPlaced.current[field] = true;
    const position = initialAmountCaret(formatAmountInput(value));
    const caret = { start: position, end: position };
    if (field === 'amount') setAmountCaret(caret);
    else if (field === 'target') setTargetCaret(caret);
    else setRateCaret(caret);
  }
  const [loadingRate, setLoadingRate] = useState(false);
  const rateRequest = useRef(0);
  const fetchingRate = useRef(false);
  const [description, setDescription] = useState(transfer?.description ?? '');
  const [dateTime, setDateTime] = useState(() => transfer ? new Date(transfer.dateTime) : new Date());
  const [pendingAction, setPendingAction] = useState<'save' | 'delete' | null>(null);
  const saving = pendingAction !== null;
  const savingRef = useRef(false);
  const { errors, showFieldError, clearError, showFormError } =
    useFormErrors<'accounts' | 'amount' | 'targetAmount' | 'rate'>();
  const { outsideTapHandlers, markInsideTouch } =
    useDismissOnOutsideTap(expanded !== null, () => setExpanded(null));

  const from = accounts.find((account) => account.syncId === selection.fromId);
  const to = accounts.find((account) => account.syncId === selection.toId);
  const crossCurrency = Boolean(from && to && from.currencyCode !== to.currencyCode);
  const amountMinor = from ? parseTransferAmount(amount, from.currencyCode) : null;
  const quotedRate = quote.field === 'rate' ? parseRate(quote.value) : null;
  const convertedAmount = from && to && crossCurrency && amountMinor !== null && quotedRate !== null
    ? convertAmountAtRate(amountMinor, from.currencyCode, to.currencyCode, quotedRate)
    : null;

  const targetAmount = quote.field === 'target'
    ? quote.value
    : convertedAmount !== null && to ? formatMinorForInput(convertedAmount, to.currencyCode) : '';
  const targetAmountMinor = crossCurrency && to
    ? parseTransferAmount(targetAmount, to.currencyCode)
    : null;
  const rate = quote.field === 'rate' ? quote.value
    : from && to && amountMinor !== null && targetAmountMinor !== null
      ? formatRate(
        rateFromAmounts(amountMinor, from.currencyCode, targetAmountMinor, to.currencyCode),
      )
      : '';

  const inputStyle = [styles.input, {
    backgroundColor: colors.surface, color: colors.textPrimary, borderColor: colors.border,
  }];

  function changeQuote(field: 'target' | 'rate', value: string) {
    rateRequest.current += 1;
    setQuote({ field, value });
    clearError('rate');
    clearError('targetAmount');
  }

  async function applyCurrentRate() {
    if (!from || !to || !crossCurrency || savingRef.current || fetchingRate.current) return;
    Keyboard.dismiss();
    setExpanded(null);
    fetchingRate.current = true;
    setLoadingRate(true);
    const request = ++rateRequest.current;

    try {
      const data = await readRateList(database, null);
      const currentRate = buildRateListRows(data, from.currencyCode)
        .find((row) => row.currencyCode === to.currencyCode)?.rate;
      if (request !== rateRequest.current) return;

      if (currentRate == null) {
        showFieldError('rate', translations.exchangeRates.ratesUnavailable);
        return;
      }
      changeQuote('rate', formatRate(currentRate));
    } catch {
      if (request === rateRequest.current) {
        showFieldError('rate', translations.exchangeRates.ratesUnavailable);
      }
    } finally {
      fetchingRate.current = false;
      setLoadingRate(false);
    }
  }

  function groupForPair(fromId: string, toId: string):
    { groupId: number; nativeGroup?: boolean; entryId?: number; version?: number } | undefined {
    if (!groupScope && personalIds.has(fromId) && personalIds.has(toId)) return;
    for (const [groupId, group] of groups) {
      const fromInGroup = group.accounts.some(({ syncId }) => syncId === fromId) || group.sharedLocalIds.has(fromId);
      const toInGroup = group.accounts.some(({ syncId }) => syncId === toId) || group.sharedLocalIds.has(toId);
      if (groupScope?.entryId != null) {
        if (group.ownedIds.has(fromId) && group.ownedIds.has(toId)) return { ...groupScope };
      } else if ((fromInGroup || toInGroup)
          && (fromInGroup || personalIds.has(fromId))
          && (toInGroup || personalIds.has(toId))) {
        if (!personalIds.has(fromId) && !(group.ownedIds.has(fromId)
            && (group.ownedIds.has(toId) || personalIds.has(toId)))) continue;
        const nativeGroup = group.ownedIds.has(fromId) && group.ownedIds.has(toId);
        if (!groupScope || !nativeGroup) return groupScope ?? { groupId, nativeGroup };
      }
    }
  }

  async function saveOnline(action: 'save' | 'delete', source: Account, target: Account) {
    if (!userId || (action === 'save' && (participantReadOnly || !groupEditable))
        || (action === 'delete' && !participant && !groupEditable)) throw new Error('Transfer permissions unavailable');
    const scope = action === 'delete' ? groupScope : groupForPair(source.syncId, target.syncId);
    const version = transfer ? scope?.version ?? transfer.serverVersion ?? undefined : undefined;
    if ((groupScope && !scope) || (transfer && version === undefined)
        || source.serverId == null || target.serverId == null) throw new Error('Sync transfer accounts first');
    const syncId = transfer?.syncId ?? newTransferId;
    const queued = await database.getFirstAsync<{ pending: number }>(
      `SELECT 1 AS pending FROM sync_outbox WHERE (entity_type = 'TRANSFER' AND entity_sync_id = ?)
        OR (entity_type = 'ACCOUNT' AND entity_sync_id IN (?, ?)) LIMIT 1`,
      syncId, source.syncId, target.syncId);
    if (queued) throw new Error('Transfer has pending local changes');
    const fields = action === 'save' && amountMinor != null ? {
      amount: formatMinorForInput(amountMinor, source.currencyCode),
      targetAmount: formatMinorForInput(targetAmountMinor ?? amountMinor, target.currencyCode),
      dateTime: summaryBounds({ from: dateTime }).from!, description,
    } : undefined;
    const onlineAccounts = scope ? { fromAccountId: source.serverId, toAccountId: target.serverId }
      : { fromAccountSyncId: source.syncId, toAccountSyncId: target.syncId };
    const key = JSON.stringify([syncId, action, scope, version, onlineAccounts, fields]);
    const command = onlineCommands.current.get(key) ?? { id: randomUUID(), occurredAt: new Date().toISOString() };
    onlineCommands.current.set(key, command);
    await withBudgetSession(userId, (headers) =>
      writeOnlineTransfer(syncId, command.id, headers, { action, fields, accounts: onlineAccounts,
        version, occurredAt: command.occurredAt, scope }));
    return true;
  }

  async function save() {
    if (participantReadOnly || savingRef.current || fetchingRate.current) return;
    if (!from || !to || from.syncId === to.syncId) {
      showFieldError('accounts', translations.transfers.transferAccountsRequired);
      return;
    }

    if (amountMinor === null) {
      showFieldError('amount', translations.common.invalidAmount);
      return;
    }

    if (crossCurrency && targetAmountMinor === null) {
      showFieldError('targetAmount', translations.common.invalidAmount);
      return;
    }

    if (!isEntryDateAllowed(dateTime)) {
      showFormError(translations.entries.entryDateInvalid(MIN_PERIOD_YEAR));
      return;
    }

    if (retained && transfer) {
      if (!userId || offline) return;
      const edit = {
        amount: retained.amount == null ? undefined : formatMinorForInput(amountMinor, from.currencyCode),
        targetAmount: retained.targetAmount == null ? undefined : formatMinorForInput(targetAmountMinor ?? amountMinor, to.currencyCode),
        dateTime: summaryBounds({ from: dateTime }).from!, description,
      };
      return mutate('save', async () => {
        await withBudgetSession(userId, (headers) => correctRetained(retained, 'TRANSFER', transfer.syncId, headers, edit));
        return true;
      });
    }
    const input = {
      fromAccountSyncId: from.syncId,
      toAccountSyncId: to.syncId,
      amountMinor, targetAmountMinor, dateTime, description, timedSync: true,
    };

    const online = groupScope || !personalIds.has(from.syncId) || !personalIds.has(to.syncId);
    if (offline && online) return;
    if (online && (groupScope || !personalIds.has(from.syncId) || !personalIds.has(to.syncId))
        && !groupForPair(from.syncId, to.syncId)) {
      showFieldError('accounts', translations.transfers.transferAccountsRequired);
      return;
    }
    await mutate('save', () => online ? saveOnline('save', from, to)
      : transfer ? updateTransfer(database, transfer.syncId, input) : createTransfer(database, input));
  }

  async function mutate(action: 'save' | 'delete', run: () => Promise<void | boolean>) {
    if (savingRef.current || fetchingRate.current) return;

    savingRef.current = true;
    onSavingChange(true);
    setExpanded(null);
    setPendingAction(action);

    try {
      let synchronize: void | boolean;
      try {
        synchronize = await run();
      } catch (error) {
        console.warn('Failed to change transfer', error);
        showFormError(action === 'delete' ? translations.transfers.deleteTransferError : translations.transfers.saveTransferError);
        return;
      }

      playCompletionFeedback();
      await onSaved(action === 'delete' ? transfer?.syncId : undefined);
      if (synchronize) refresh();
    } finally {
      savingRef.current = false;
      onSavingChange(false);
      setPendingAction(null);
    }
  }

  function confirmDelete() {
    if (!transfer || savingRef.current || fetchingRate.current || (offline && groupScope)) return;

    Keyboard.dismiss();
    setExpanded(null);
    showAlert(translations.transfers.deleteTransferConfirmation, undefined, [
      { text: translations.common.cancel, style: 'cancel' },
      {
        text: translations.common.confirmAction,
        style: 'destructive',
        onPress: () => {
          if (retained) {
            if (!userId || offline) return;
            void mutate('delete', async () => {
              await withBudgetSession(userId, (headers) => correctRetained(retained, 'TRANSFER', transfer.syncId, headers));
              return true;
            });
            return;
          }
          const online = groupScope;
          if (online && offline) return;
          if (online) {
            const source = accounts.find(({ syncId }) => syncId === transfer.fromAccountSyncId);
            const target = accounts.find(({ syncId }) => syncId === transfer.toAccountSyncId);
            if (source && target) void mutate('delete', () => saveOnline('delete', source, target));
          } else {
            void mutate('delete', () => deleteTransfer(database, transfer.syncId, true));
          }
        },
      },
    ]);
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen} {...outsideTapHandlers}>
        <FormHeader title={transfer ? translations.transfers.editTransfer : translations.transfers.newTransfer} onBack={onCancel} disabled={saving} />
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">

            {(['fromId', 'toId'] as const).map((field) => {
              const isSource = field === 'fromId';
              const label = isSource ? translations.transfers.transferFrom : translations.transfers.transferTo;
              const excludedId = isSource ? selection.toId : selection.fromId;
              const originalId = isSource ? transfer?.fromAccountSyncId : transfer?.toAccountSyncId;

              return (
                <View key={field} style={styles.field}>
                  <Text style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
                  <AccountSelect
                    label={label}
                    accounts={accounts.filter((account) => {
                      if (account.syncId === selection[field]) return true;
                      return account.syncId !== excludedId &&
                      (!isSource || personalIds.has(account.syncId) || (!participant && groupOptions != null &&
                        groups.some(([, group]) => group.ownedIds.has(account.syncId)))) &&
                      (account.archivedAt === null || account.syncId === originalId) &&
                      (!excludedId || (personalIds.has(account.syncId) && personalIds.has(excludedId) && !groupScope)
                        || groupForPair(isSource ? account.syncId : excludedId, isSource ? excludedId : account.syncId) != null);
                    })}
                    disabledAccountIds={offlineAccounts}
                    value={selection[field]}
                    expanded={expanded === field}
                    onExpandedChange={(open) => setExpanded(open ? field : null)}
                    onTouchInside={markInsideTouch}
                    onChange={(id) => {
                      if (id === selection[field]) return;
                      const next = accounts.find((account) => account.syncId === id);
                      if (isSource && from && next?.currencyCode !== from.currencyCode) setAmount('');
                      const oldCurrency = isSource ? from?.currencyCode : to?.currencyCode;
                      if (next?.currencyCode !== oldCurrency) changeQuote('target', '');
                      setSelection((current) => ({ ...current, [field]: id }));
                      clearError('accounts');
                      clearError('amount');
                      clearError('targetAmount');
                    }}
                    disabled={saving || participantReadOnly || Boolean(retained)}
                  />
                </View>
              );
            })}
            <FieldError message={errors.accounts} />

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>
                {crossCurrency ? translations.transfers.transferDebit : translations.entries.entryAmount}
                {from ? ` · ${from.currencyCode}` : ''}
              </Text>
              <TextInput
                accessibilityLabel={crossCurrency ? translations.transfers.transferDebit : translations.entries.entryAmount}
                selection={amountCaret}
                onFocus={() => placeInitialCaret('amount', amount)}
                value={formatAmountInput(amount)}
                onChangeText={(value) => { setAmount(stripAmountGrouping(value)); clearError('amount'); }}
                keyboardType="decimal-pad"
                editable={!saving && !participantReadOnly}
                style={inputStyle}
              />
              <FieldError message={errors.amount} />
            </View>

            {crossCurrency && (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textPrimary }]}>
                  {translations.transfers.transferCredit} · {to?.currencyCode}
                </Text>
                <TextInput
                  accessibilityLabel={translations.transfers.transferCredit}
                  selection={targetCaret}
                  onFocus={() => placeInitialCaret('target', targetAmount)}
                  value={formatAmountInput(targetAmount)}
                  onChangeText={(value) => changeQuote('target', stripAmountGrouping(value))}
                  keyboardType="decimal-pad"
                  editable={!saving && !participantReadOnly}
                  style={inputStyle}
                />
                <FieldError message={errors.targetAmount} />
                <Text style={[styles.or, { color: colors.textPrimary }]}>{translations.transfers.transferOr}</Text>
                <Text style={[styles.label, styles.rateLabel, { color: colors.textPrimary }]}>
                  {translations.transfers.transferRate}
                </Text>
                <View style={styles.rateRow}>
                  <TextInput
                    accessibilityLabel={translations.transfers.transferRate}
                    selection={rateCaret}
                    onFocus={() => placeInitialCaret('rate', rate)}
                    value={formatAmountInput(rate)}
                    onChangeText={(value) => changeQuote('rate', stripAmountGrouping(value))}
                    keyboardType="decimal-pad"
                    editable={!saving && !participantReadOnly}
                    style={[inputStyle, styles.rateField]}
                  />
                  <View style={styles.rateButton}>
                    <AppButton
                      title={translations.transfers.transferCurrentRate}
                      nativeGlass
                      compact
                      disabled={saving || participantReadOnly || offline}
                      loading={loadingRate}
                      onPress={() => void applyCurrentRate()}
                    />
                  </View>
                </View>
                <FieldError message={errors.rate} />
              </View>
            )}

            <EntryDateTime value={dateTime} onChange={setDateTime} disabled={saving || participantReadOnly} />

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>{translations.common.description}</Text>
              <TextInput
                accessibilityLabel={translations.common.description}
                value={description}
                onChangeText={setDescription}
                editable={!saving && !participantReadOnly}
                multiline
                style={[inputStyle, styles.description]}
              />
            </View>

          </ScrollView>
        </KeyboardAvoidingView>
          <View style={[styles.actions, { marginBottom: -Math.min(24, bottomInset) }]}>
            <AppButton
              title={pendingAction === 'save' ? translations.common.saving : translations.common.save}
              variant="primary"
              nativeGlass
              rightIcon="check"
              keepTitleCentered
              disabled={participantReadOnly || !groupEditable || (offline && (Boolean(groupScope || retained) || offlineAccounts?.has(selection.fromId ?? '') || offlineAccounts?.has(selection.toId ?? ''))) || loadingRate || pendingAction === 'delete'}
              loading={pendingAction === 'save'}
              onPress={() => void save()}
            />
            {transfer && (
              <AppButton
                title={translations.transfers.deleteTransfer}
                nativeGlass
                rightIcon="delete"
                keepTitleCentered
                variant="danger"
                disabled={(!participant && !groupEditable) || (offline && Boolean(groupScope || retained)) || loadingRate || pendingAction === 'save'}
                loading={pendingAction === 'delete'}
                onPress={confirmDelete}
              />
            )}
            <AppButton
              title={translations.common.cancel}
              nativeGlass
              rightIcon="cancel"
              keepTitleCentered
              disabled={saving}
              onPress={onCancel}
            />
          </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 20, gap: 12 },
  field: { gap: 6 },
  label: { fontSize: 15, fontWeight: '600' },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16
  },
  description: {
    minHeight: 48,
    paddingVertical: 10,
    textAlignVertical: 'top',
  },
  or: {
    textAlign: 'center',
    fontSize: 14,
    marginVertical: 2
  },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rateField: { flex: 2, minWidth: 0 },
  rateButton: { flex: 1, minWidth: 0 },
  actions: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 10, gap: 8 },
  rateLabel: {
    marginTop: -22,
    marginBottom: 0,
  },
});
