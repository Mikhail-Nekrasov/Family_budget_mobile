import { AccountForm } from '@/components/accounts/account-form';
import { FormScreen } from '@/components/form-screen';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { listWritableSharedEntryAccounts, readGroupCache, readGroupEntryOptions } from '@/services/group-snapshot-cache';
import type { OperationPermissions } from '@/api/api-groups';
import { DEFAULT_CATEGORIES } from '@/constants/default-categories';
import { randomUUID } from 'expo-crypto';
import { ApiError } from '@/api/api-error';
import { deleteSharedEntry, saveSharedEntry, type SharedCategoryChoice, type ShareEntryScope } from '@/api/api-shared-entries';
import { useBudgetAuth } from '@/components/budget-auth';
import { summaryBounds } from '@/services/group-summary-data';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { FormHeader } from '@/components/form-header';
import { useSQLiteContext } from 'expo-sqlite';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect } from '@/components/accounts/account-select';
import { AppButton } from '@/components/app-button';
import { CategoryForm } from '@/components/categories/category-form';
import { CategoryIcon } from '@/components/categories/category-icon';
import { CompactIconSelect } from '@/components/compact-icon-select';
import { EntryCalculator } from '@/components/entries/entry-calculator';
import { EntryDateTime } from '@/components/entries/entry-date-time';
import { FieldError } from '@/components/field-error';
import { ScreenBackground } from '@/components/screen-background';
import { getOtherCategoryIconKey } from '@/constants/category-icons';
import { useDismissOnOutsideTap } from '@/hooks/use-dismiss-on-outside-tap';
import { useFormErrors } from '@/hooks/use-form-errors';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import type { Category } from '@/models/category';
import type { Entry } from '@/models/entry';
import type { EntryType } from '@/models/entry-type';
import {
  getAccountBySyncId,
  getAccounts,
} from '@/repositories/account-repository';
import { getCategories } from '@/repositories/category-repository';
import {
  createEntry,
  deleteEntry,
  getRecentEntryUsage,
  updateEntry,
} from '@/repositories/entry-repository';
import { getCategoryName } from '@/utils/category-name';
import { getCategoryPreviewIds } from '@/utils/category-preview';
import {
  isEntryDateAllowed,
  MIN_PERIOD_YEAR,
} from '@/utils/entry-period';
import {
  playCompletionFeedback,
  playSelectionFeedback
} from '@/utils/haptic-feedback';
import { currencyFractionDigits, parseAmountToMinor } from '@/utils/money';
import { deleteAmountGrouping, formatAmountInput, initialAmountCaret, stripAmountGrouping } from '@/utils/format-amount-input';
import { rankByRecentUsage } from '@/utils/rank-by-recent-usage';

export type EntryFormProps = {
  type: EntryType;
  entry?: Entry;
  initialDate?: Date;
  shared?: ShareEntryScope & { account: Account; accountId?: number };
  onSavingChange?: (saving: boolean) => void;
  onSaved: () => void;
  onCancel: () => void;
};

type SharedChoice = NonNullable<EntryFormProps['shared']> & { categories: Category[] };

function sharedCategories(choices: readonly SharedCategoryChoice[], type: EntryType): Category[] {
  return choices.filter((choice) => choice.type === type).map((choice) => ({
    syncId: choice.syncId ?? `default:${choice.defaultKey}`,
    serverId: choice.categoryId, serverVersion: null, name: choice.name, type, defaultKey: choice.defaultKey,
    nameOverrides: {}, sortOrder: 0, iconColor: choice.color ?? null,
    iconKey: choice.iconKey ?? DEFAULT_CATEGORIES.find(({ key }) => key === choice.defaultKey)?.iconKey
      ?? getOtherCategoryIconKey(type),
  }));
}

type LoadStatus = 'loading' | 'ready' | 'error';

export function EntryForm({
  type,
  entry,
  initialDate,
  shared,
  onSavingChange,
  onSaved,
  onCancel,
}: EntryFormProps) {
  const bottomInset = useSafeAreaInsets().bottom;
  const database = useSQLiteContext();
  const { refresh } = useBudgetSyncStatus();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const [newSharedId] = useState(randomUUID);
  const commands = useRef(new Map<string, string>());
  const { translations, locale, language } = useLanguage();
  const colors = useThemeColors();

  const [customTitle, setCustomTitle] = useState<string | null>(entry?.title ?? null);
  const [accountFormVisible, setAccountFormVisible] = useState(false);
  const [accountOptionsRevision, setAccountOptionsRevision] = useState(0);
  const [calculatorVisible, setCalculatorVisible] = useState(false);
  const { width: screenWidth } = useWindowDimensions();
  const [amount, setAmount] = useState('');
  const [amountSelection, setAmountSelection] = useState<{ start: number; end: number }>();
  const placedInitialAmountCaret = useRef(false);
  const formattedAmount = formatAmountInput(amount);

  useEffect(() => {
    if (!amountSelection) return;
    // Release the selection after React Native applies it so the caret can move freely.
    const frame = requestAnimationFrame(() => setAmountSelection(undefined));
    return () => cancelAnimationFrame(frame);
  }, [amountSelection]);
  const titleRef = useRef<ComponentRef<typeof TextInput>>(null);
  const amountRef = useRef<ComponentRef<typeof TextInput>>(null);

  const {
    errors,
    clearError,
    showFieldError,
    showFormError,
  } = useFormErrors<'title' | 'amount' | 'category' | 'date'>();

  const [description, setDescription] = useState(entry?.description ?? '');
  const [dateTime, setDateTime] = useState(() => {
    if (entry) {
      return new Date(entry.dateTime);
    }

    const now = initialDate ? new Date(initialDate) : new Date();
    now.setSeconds(0, 0);
    return now;
  });

  const [permissions, setPermissions] = useState<OperationPermissions>();
  const ownEntry = entry === undefined || (entry.createdByUserId != null && String(entry.createdByUserId) === userId);
  const readOnly = shared !== undefined && !(ownEntry ? permissions?.ownOperations : permissions?.otherOperations);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [sharedChoices, setSharedChoices] = useState<SharedChoice[]>([]);
  const [personalCategories, setPersonalCategories] = useState<Category[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryPreviewIds, setCategoryPreviewIds] = useState<string[]>([]);

  const [accountSyncId, setAccountSyncId] = useState<string | null>(
    null,
  );
  const [categorySyncId, setCategorySyncId] = useState<string | null>(
    null,
  );

  const [accountExpanded, setAccountExpanded] = useState(false);
  const { outsideTapHandlers, markInsideTouch } = useDismissOnOutsideTap(
    accountExpanded,
    () => setAccountExpanded(false),
  );

  const [status, setStatus] = useState<LoadStatus>('loading');
  const [pendingAction, setPendingAction] =
    useState<'save' | 'delete' | null>(null);
  const saving = pendingAction !== null;
  const savingRef = useRef(false);

  useEffect(() => {
    let active = true;

    async function loadOptions() {
      try {
        const options = shared ? await readGroupEntryOptions(database, shared.groupId, shared.shareId) : undefined;
        const [
          loadedAccounts,
          loadedCategories,
          recentUsage,
          originalAccount,
        ] = await Promise.all([
          shared ? Promise.resolve([shared.account]) : getAccounts(database),
          shared ? Promise.resolve(sharedCategories(options?.categories ?? [], type)) : getCategories(database, type),
          shared ? Promise.resolve([]) : getRecentEntryUsage(database, type),
          shared ? Promise.resolve(shared.account) : entry
            ? getAccountBySyncId(database, entry.accountSyncId)
            : Promise.resolve(null),
        ]);

        const available = !entry && !shared && userId ? await readGroupCache(database).catch(() => undefined) : undefined;
        const choices = new Map<string, SharedChoice>();
        const localIds = new Set(loadedAccounts.map(({ syncId }) => syncId));
        for (const { groupId, account, categories } of userId ? listWritableSharedEntryAccounts(available, userId, type) : []) {
          if (localIds.has(account.accountSyncId) || choices.has(account.accountSyncId)) continue;
          choices.set(account.accountSyncId, {
            groupId, shareId: account.id, accountId: account.accountId ?? undefined,
            categories: sharedCategories(categories, type),
            account: {
              syncId: account.accountSyncId, serverId: account.accountId, serverVersion: null,
              name: account.name, currencyCode: account.currencyCode, iconKey: account.iconKey ?? 'cash',
              iconColor: account.color ?? null, ownerId: account.ownerId, ownerUsername: account.ownerUsername,
              balanceVisible: account.balanceVisible && account.balance != null,
              balanceMinor: account.balanceVisible && account.balance != null
                ? parseAmountToMinor(String(account.balance), currencyFractionDigits(account.currencyCode)) ?? 0 : 0,
              archivedAt: null, description: null, isHidden: 0, openingBalanceMinor: 0,
            },
          });
        }

        if (!active) {
          return;
        }

        if (entry && !originalAccount) {
          throw new Error('Original account not found');
        }

        if (
          originalAccount &&
          !loadedAccounts.some(
            (account) => account.syncId === originalAccount.syncId,
          )
        ) {
          loadedAccounts.push(originalAccount);
        }

        const rankedAccounts = rankByRecentUsage(
          loadedAccounts,
          recentUsage.map((entry) => entry.accountSyncId),
          (account) => account.syncId,
        );

        const rankedCategories = rankByRecentUsage(
          loadedCategories,
          recentUsage.map((entry) => entry.categorySyncId),
          (category) => category.syncId,
        );

        setPermissions(options?.permissions);
        const foreign = [...choices.values()];
        const firstChoice = rankedAccounts.length === 0 ? foreign[0] : undefined;
        const initialCategories = firstChoice?.categories ?? rankedCategories;
        setSharedChoices(foreign);
        setAccounts([...rankedAccounts, ...foreign.map(({ account }) => account)]);
        setPersonalCategories(rankedCategories);
        setCategories(initialCategories);
        setCategoryPreviewIds(getCategoryPreviewIds(
          initialCategories,
          recentUsage[0]?.categorySyncId,
        ));

        setAccountSyncId(
          entry?.accountSyncId ?? rankedAccounts[0]?.syncId ?? firstChoice?.account.syncId ?? null,
        );

        if (entry && originalAccount) {
          const digits = new Intl.NumberFormat('en', {
            style: 'currency',
            currency: originalAccount.currencyCode,
          }).resolvedOptions().maximumFractionDigits ?? 2;

          const raw = String(entry.amountMinor).padStart(digits + 1, '0');
          setAmount(
            digits === 0
              ? raw
              : `${raw.slice(0, -digits)}.${raw.slice(-digits)}`,
          );
        }

        setCategorySyncId(
          shared && entry?.sharedScope?.categoryDefaultKey
            ? `default:${entry.sharedScope.categoryDefaultKey}`
            : entry?.categorySyncId ?? initialCategories[0]?.syncId ?? null,
        );

        setStatus('ready');
      } catch (error) {
        console.warn('Failed to load entry options', error);

        if (active) {
          setStatus('error');
        }
      }
    }

    void loadOptions();

    return () => {
      active = false;
    };
  // Creating an account is the only nested form action that reloads these options.
  }, [database, type, entry, shared, accountOptionsRevision, userId]);

  const activeShare = shared ?? sharedChoices.find(({ account }) => account.syncId === accountSyncId);
  const foreignOwner = activeShare?.account.ownerUsername && String(activeShare.account.ownerId) !== userId
    ? activeShare.account.ownerUsername : undefined;
  const selectedAccount = accounts.find(
    (account) => account.syncId === accountSyncId,
  );

  const selectedCategory = categories.find((category) => category.syncId === categorySyncId);
  const title = customTitle ?? (selectedCategory ? getCategoryName(selectedCategory, language) : '');

  const needsAccount = status === 'ready' && !entry && !shared && accounts.length === 0;
  const optionsAvailable =
    status === 'ready' &&
    accounts.length > 0 &&
    categories.length > 0;

  const inputStyle = [
    styles.input,
    {
      color: colors.textPrimary,
      backgroundColor: colors.surface,
      borderColor: colors.border,
    },
  ];

  function acceptCreatedCategory(category: Category) {
    setPersonalCategories((current) => [...current.filter((item) => item.syncId !== category.syncId), category]);
    setCategories((current) => {
      const withoutDuplicate = current.filter(
        (item) => item.syncId !== category.syncId,
      );

      return [...withoutDuplicate, category];
    });

    setCategorySyncId(category.syncId);
    clearError('category');
  }

  function commandId(payload: string) {
    const id = commands.current.get(payload) ?? randomUUID();
    commands.current.set(payload, id);
    return id;
  }

  function sharedError(error: unknown, fallback: string) {
    return activeShare && error instanceof ApiError && error.status === 403
      ? translations.sharing.permissionError : fallback;
  }

  async function saveEntry() {
    if (savingRef.current || readOnly) {
      return;
    }

    if (!selectedAccount) {
      showFormError(translations.entries.entryOptionsRequired);
      return;
    }

    if (!categorySyncId) {
      showFieldError(
        'category',
        translations.categories.entryCategoryRequired,
      );
      return;
    }

    const fractionDigits = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: selectedAccount.currencyCode,
    }).resolvedOptions().maximumFractionDigits ?? 2;

    const normalizedAmount = amount.trim().replace(',', '.');

    const hasNonZeroFraction =
      /^-?\d+\.\d+$/.test(normalizedAmount) &&
      /[1-9]/.test(normalizedAmount.split('.')[1]);

    if (fractionDigits === 0 && hasNonZeroFraction) {
      showFieldError(
        'amount',
        translations.common.currencyWholeAmountRequired,
        amountRef,
      );
      return;
    }

    const amountToParse = fractionDigits === 0
      ? normalizedAmount.replace(/\.0+$/, '')
      : normalizedAmount;

    const amountMinor = parseAmountToMinor(
      amountToParse,
      fractionDigits,
    );

    if (amountMinor === null || amountMinor <= 0) {
      showFieldError(
        'amount',
        translations.entries.entryAmountInvalid,
        amountRef,
      );
      return;
    }

    if (title.trim().length === 0) {
      showFieldError(
        'title',
        translations.entries.entryTitleRequired,
        titleRef,
      );
      return;
    }

    if (!isEntryDateAllowed(dateTime)) {
      showFieldError(
        'date',
        translations.entries.entryDateInvalid(MIN_PERIOD_YEAR),
      );
      return;
    }

    savingRef.current = true;
    setPendingAction('save');
    onSavingChange?.(true);

    try {
      const input = {
        title,
        type,
        amountMinor,
        dateTime,
        description,
        accountSyncId: selectedAccount.syncId,
        categorySyncId,
      };

      if (activeShare) {
        const category = categories.find((option) => option.syncId === categorySyncId);
        if (!userId || !category) throw new Error('Shared account options unavailable');
        const digits = String(amountMinor).padStart(fractionDigits + 1, '0');
        const payload = {
          syncId: entry?.syncId ?? newSharedId, expectedVersion: entry?.serverVersion ?? null,
          title: title.trim(), type,
          amount: fractionDigits === 0 ? digits : `${digits.slice(0, -fractionDigits)}.${digits.slice(-fractionDigits)}`,
          dateTime: summaryBounds({ from: dateTime }).from!,
          description, categoryId: category.defaultKey ? null : category.serverId, defaultKey: category.defaultKey,
        };
        await withBudgetSession(userId, (headers) => saveSharedEntry(activeShare, entry?.syncId,
          commandId(JSON.stringify([activeShare.groupId, activeShare.shareId, payload])), payload, headers));
      } else if (entry) {
        await updateEntry(database, entry.syncId, input);
      } else {
        await createEntry(database, input);
      }
    } catch (error) {
      console.warn('Failed to save entry', error);

      showFormError(sharedError(error, translations.entries.saveEntryError));
      return;
    } finally {
      savingRef.current = false;
      setPendingAction(null);
      onSavingChange?.(false);
    }

    if (activeShare) refresh();
    playCompletionFeedback();
    onSaved();
  }

  async function removeEntry() {
    if (!entry || savingRef.current || readOnly) {
      return;
    }

    savingRef.current = true;
    setPendingAction('delete');
    onSavingChange?.(true);

    try {
      if (shared) {
        const version = entry.serverVersion;
        if (!userId || version == null) throw new Error('Shared entry version unavailable');
        await withBudgetSession(userId, (headers) => deleteSharedEntry(shared, entry.syncId, version,
          commandId(`delete:${version}`), headers));
      } else {
        await deleteEntry(database, entry.syncId);
      }
    } catch (error) {
      console.warn('Failed to delete entry', error);
      showFormError(sharedError(error, translations.entries.deleteEntryError));
      return;
    } finally {
      savingRef.current = false;
      setPendingAction(null);
      onSavingChange?.(false);
    }

    if (shared) refresh();
    playCompletionFeedback();
    onSaved();
  }

  function confirmDeleteEntry() {
    if (!entry || savingRef.current || readOnly) {
      return;
    }

    Alert.alert(translations.entries.deleteEntryConfirmation(entry.title), undefined, [
      { text: translations.common.cancel, style: 'cancel' },
      {
        text: translations.common.confirmAction,
        style: 'destructive',
        onPress: () => void removeEntry(),
      },
    ]);
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen} {...outsideTapHandlers}>
        <FormHeader title={entry
                ? type === 'EXPENSE'
                  ? translations.entries.editExpense
                  : translations.entries.editIncome
                : type === 'EXPENSE'
                  ? translations.entries.newExpense
                  : translations.entries.newIncome} onBack={onCancel} disabled={saving} />
        <KeyboardAvoidingView
          style={styles.screen}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            style={styles.screen}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >

            {status === 'loading' ? (
              <ActivityIndicator
                color={colors.textPrimary}
                accessibilityLabel={translations.common.loading}
              />
            ) : status === 'error' ? (
              <Text style={{ color: colors.textSecondary }}>
                {translations.entries.entryOptionsError}
              </Text>
            ) : !optionsAvailable ? (
              <>
              <Text style={{ color: colors.textSecondary }}>
                {needsAccount ? translations.entries.activeAccountRequired : translations.entries.entryOptionsRequired}
              </Text>
            {needsAccount && <AppButton title={translations.accounts.newAccount} nativeGlass rightSymbol="＋"
              onPress={() => setAccountFormVisible(true)} />}
              </>
            ) : (
              <>
                <Text style={[styles.label, { color: colors.textPrimary }]}>{translations.entries.entryAmount}</Text>
                <View style={styles.amountRow}>
                  <View style={styles.amountLeft}>
                    <AppButton
                      title={translations.calculator.calculator}
                      rightIcon="calculator"
                      iconOnly
                      nativeGlass
                      disabled={saving || readOnly || !selectedAccount}
                      onPress={() => {
                        Keyboard.dismiss();
                        setAccountExpanded(false);
                        setCalculatorVisible(true);
                      }}
                    />
                  </View>

                  <TextInput
                    accessibilityLabel={translations.entries.entryAmount}
                    value={formattedAmount}
                    keyboardType="decimal-pad"
                    editable={!saving && !readOnly}
                    ref={amountRef}
                    selection={amountSelection}
                    onFocus={() => {
                      if (!entry || placedInitialAmountCaret.current) return;
                      placedInitialAmountCaret.current = true;
                      const caret = initialAmountCaret(formattedAmount);
                      setAmountSelection({ start: caret, end: caret });
                    }}
                    onChangeText={(text) => {
                      const deletion = deleteAmountGrouping(formattedAmount, text);
                      if (deletion) {
                        setAmount(deletion.amount);
                        setAmountSelection({ start: deletion.caret, end: deletion.caret });
                      } else {
                        setAmount(stripAmountGrouping(text));
                      }
                      clearError('amount');
                    }}
                    style={[
                      inputStyle,
                      readOnly && { opacity: 0.6 },
                      styles.amount,
                      { width: screenWidth * 0.5 },
                      errors.amount && { borderColor: colors.danger },
                    ]}
                  />

                  <View style={styles.amountRight}>
                    <Text style={[styles.amountCurrency, { color: colors.textSecondary }]}>
                      {selectedAccount?.currencyCode}
                    </Text>
                  </View>
                </View>
                <FieldError message={errors.amount} />

                <Text style={[styles.label, { color: colors.textPrimary }]}>
                  {translations.entries.entryTitle}
                </Text>

                <TextInput
                  accessibilityLabel={translations.entries.entryTitle}
                  value={title}
                  maxLength={255}
                  editable={!saving && !readOnly}
                  ref={titleRef}
                  onChangeText={(text) => {
                    setCustomTitle(text);
                    clearError('title');
                  }}
                  style={[
                    inputStyle,
                    readOnly && { opacity: 0.6 },
                    errors.title && {
                      borderColor: colors.danger,
                    },
                  ]}
                  returnKeyType="done"
                  submitBehavior="blurAndSubmit"
                />

                <FieldError message={errors.title} />

                <Text style={[styles.label, { color: colors.textPrimary }]}>
                  {foreignOwner ? translations.sharing.accountOf(foreignOwner) : translations.accounts.entryAccount}
                </Text>

                <AccountSelect
                  accounts={accounts}
                  value={accountSyncId}
                  expanded={accountExpanded}
                  onExpandedChange={setAccountExpanded}
                  onTouchInside={markInsideTouch}
                  onChange={(syncId) => {
                    setAccountSyncId(syncId);
                    const next = sharedChoices.find(({ account }) => account.syncId === syncId)?.categories ?? personalCategories;
                    if (next !== categories) {
                      const match = next.find((item) => item.syncId === categorySyncId
                        || (item.defaultKey && item.defaultKey === selectedCategory?.defaultKey));
                      setCategories(next);
                      setCategorySyncId(match?.syncId ?? next[0]?.syncId ?? null);
                      setCategoryPreviewIds(getCategoryPreviewIds(next, match?.syncId));
                    }
                    clearError('amount');
                  }}
                  showBalance={shared === undefined}
                  disabled={saving || readOnly || shared !== undefined}
                />

                <Text style={[styles.label, { color: colors.textPrimary }]}>
                  {translations.categories.entryCategory}
                </Text>

                <CompactIconSelect
                  title={translations.categories.entryCategory}
                  options={categories.map((category) => ({
                    value: category.syncId,
                    label: getCategoryName(category, language),
                    backgroundColor: category.iconColor,
                  }))}
                  previewValues={categoryPreviewIds}
                  value={categorySyncId}
                  onChange={(syncId) => {
                    if (
                      syncId !== categorySyncId &&
                      categories.some((category) => category.syncId === syncId)
                    ) {
                      playSelectionFeedback();
                    }
                    setCategorySyncId(syncId);
                    clearError('category');
                  }}
                  disabled={saving || readOnly}
                  showLabels
                  renderCreateForm={activeShare ? undefined : (onCreated, onCancel) => (
                    <CategoryForm
                      type={type}
                      onSaved={(category) => {
                        acceptCreatedCategory(category);
                        onCreated(category.syncId);
                      }}
                      onCancel={onCancel}
                    />
                  )}
                  renderIcon={(syncId, color, size) => {
                    const category = categories.find(
                      (item) => item.syncId === syncId,
                    );

                    return (
                      <CategoryIcon
                        iconKey={category?.iconKey ?? getOtherCategoryIconKey(type)}
                        color={color}
                        size={size}
                      />
                    );
                  }}
                />

                <FieldError message={errors.category} />

                <EntryDateTime
                  value={dateTime}
                  onChange={(value) => {
                    setDateTime(value);
                    clearError('date');
                  }}
                  disabled={saving || readOnly}
                />

                <FieldError message={errors.date} />

                <Text style={[styles.label, { color: colors.textPrimary }]}>
                  {translations.common.description}
                </Text>

                <TextInput
                  accessibilityLabel={translations.common.description}
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  scrollEnabled={false}
                  editable={!saving && !readOnly}
                  style={[
                    inputStyle,
                    readOnly && { opacity: 0.6 },
                    styles.description,
                  ]}
                />
              </>
            )}

          </ScrollView>
        </KeyboardAvoidingView>
          <View style={[styles.actions, { marginBottom: -Math.min(24, bottomInset) }]}>
            {optionsAvailable && (
              <AppButton
                title={pendingAction === 'save' ? translations.common.saving : translations.common.save}
                variant="primary"
                rightIcon="check"
                loading={pendingAction === 'save'}
                disabled={saving || readOnly}
                nativeGlass
                onPress={() => void saveEntry()}
              />
            )}

            {entry && status === 'ready' && (
              <AppButton
                title={translations.entries.deleteEntry}
                rightIcon="delete"
                loading={pendingAction === 'delete'}
                variant="danger"
                nativeGlass
                disabled={saving || readOnly}
                onPress={confirmDeleteEntry}
              />
            )}

            <AppButton
              title={translations.common.cancel}
              rightIcon="cancel"
              nativeGlass
              disabled={saving}
              onPress={onCancel}
            />
          </View>
        <FormScreen visible={accountFormVisible} onBack={() => setAccountFormVisible(false)}>
          {accountFormVisible && <AccountForm onCancel={() => setAccountFormVisible(false)} onSaved={() => {
            setAccountFormVisible(false);
            setAccountOptionsRevision((revision) => revision + 1);
          }} />}
        </FormScreen>
        {selectedAccount && (
          <EntryCalculator
            visible={calculatorVisible}
            amount={amount}
            currencyCode={selectedAccount.currencyCode}
            onUse={(value) => {
              setAmount(value);
              clearError('amount');
              setCalculatorVisible(false);
            }}
            onClose={() => setCalculatorVisible(false)}
          />
        )}
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 8,
  },
  actions: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  amountLeft: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  amountRight: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  amount: {
    minHeight: 54,
    paddingVertical: 8,
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  amountCurrency: {
    fontSize: 15,
    fontWeight: '600',
  },
  description: {
    minHeight: 48,
    paddingVertical: 10,
    textAlignVertical: 'top',
  },
});