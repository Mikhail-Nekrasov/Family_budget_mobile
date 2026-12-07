import { useThemeColors } from '@/hooks/use-theme-colors';
import { FormHeader } from '@/components/form-header';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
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
  onSaved: () => void | Promise<void>;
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

export function TransferForm({ accounts, initialSelection, transfer, onSavingChange, onSaved, onCancel }: Props) {
  const bottomInset = useSafeAreaInsets().bottom;
  const database = useSQLiteContext();
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const [selection, setSelection] = useState(initialSelection);
  const [expanded, setExpanded] = useState<keyof TransferSelection | null>(null);
  const [amount, setAmount] = useState(() => transfer
    ? formatMinorForInput(transfer.amountMinor, transfer.sourceCurrencyCode)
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

  async function save() {
    if (savingRef.current || fetchingRate.current) return;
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

    const input = {
      fromAccountSyncId: from.syncId,
      toAccountSyncId: to.syncId,
      amountMinor, targetAmountMinor, dateTime, description,
    };

    await mutate('save', () => transfer
      ? updateTransfer(database, transfer.syncId, input)
      : createTransfer(database, input));
  }

  async function mutate(action: 'save' | 'delete', run: () => Promise<void>) {
    if (savingRef.current || fetchingRate.current) return;

    savingRef.current = true;
    onSavingChange(true);
    setExpanded(null);
    setPendingAction(action);

    try {
      try {
        await run();
      } catch (error) {
        console.warn('Failed to change transfer', error);
        showFormError(action === 'delete' ? translations.transfers.deleteTransferError : translations.transfers.saveTransferError);
        return;
      }

      playCompletionFeedback();
      await onSaved();
    } finally {
      savingRef.current = false;
      onSavingChange(false);
      setPendingAction(null);
    }
  }

  function confirmDelete() {
    if (!transfer || savingRef.current || fetchingRate.current) return;

    Keyboard.dismiss();
    setExpanded(null);
    Alert.alert(translations.transfers.deleteTransferConfirmation, undefined, [
      { text: translations.common.cancel, style: 'cancel' },
      {
        text: translations.common.confirmAction,
        style: 'destructive',
        onPress: () => void mutate('delete', () => deleteTransfer(database, transfer.syncId)),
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
                    accounts={accounts.filter((account) => account.syncId !== excludedId &&
                      (account.archivedAt === null || account.syncId === originalId))}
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
                    disabled={saving}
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
                editable={!saving}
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
                  editable={!saving}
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
                    editable={!saving}
                    style={[inputStyle, styles.rateField]}
                  />
                  <View style={styles.rateButton}>
                    <AppButton
                      title={translations.transfers.transferCurrentRate}
                      nativeGlass
                      compact
                      disabled={saving}
                      loading={loadingRate}
                      onPress={() => void applyCurrentRate()}
                    />
                  </View>
                </View>
                <FieldError message={errors.rate} />
              </View>
            )}

            <EntryDateTime value={dateTime} onChange={setDateTime} disabled={saving} />

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>{translations.common.description}</Text>
              <TextInput
                accessibilityLabel={translations.common.description}
                value={description}
                onChangeText={setDescription}
                editable={!saving}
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
              disabled={loadingRate || pendingAction === 'delete'}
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
                disabled={loadingRate || pendingAction === 'save'}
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
