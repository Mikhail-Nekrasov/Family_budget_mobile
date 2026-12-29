import { showAlert } from '@/components/show-alert';
import { isDeletedUser } from '@/utils/deleted-user';
import { correctRetained } from '@/services/retained-operation';
import { useOffline } from '@/hooks/use-offline';
import { AccountForm } from '@/components/accounts/account-form';
import { FormScreen } from '@/components/form-screen';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { listWritableSharedEntryAccounts, readGroupCache, readGroupEntryOptions } from '@/services/group-snapshot-cache';
import { getMyOperationPermissions, type OperationPermissions } from '@/api/api-groups';
import { DEFAULT_CATEGORIES } from '@/constants/default-categories';
import { randomUUID } from 'expo-crypto';
import { ApiError } from '@/api/api-error';
import { deleteGroupOwnedEntry, saveGroupOwnedEntry, deleteSharedEntry, listEntryMoveTargetOptions, listSharedEntryCategories, moveSharedEntry, saveSharedEntry, type SharedCategoryChoice } from '@/api/api-shared-entries';
import { useBudgetAuth } from '@/components/budget-auth';
import { summaryBounds } from '@/services/group-summary-data';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { FormHeader } from '@/components/form-header';
import { useSQLiteContext } from 'expo-sqlite';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
  shared?: NonNullable<Entry['sharedScope']> & { account: Account };
  onSavingChange?: (saving: boolean) => void;
  onSaved: () => void;
  onCancel: () => void;
};

type MoveChoice = Pick<NonNullable<EntryFormProps['shared']>, 'groupId' | 'accountId' | 'account'> & { categories: Category[] };

type SharedChoice = NonNullable<EntryFormProps['shared']> & { unconfirmed?: boolean; categories: Category[] };

function sharedCategories(
  choices: readonly SharedCategoryChoice[],
  type: EntryType,
  localColors: ReadonlyMap<string, Category['iconColor']>,
): Category[] {
  return choices.filter((choice) => choice.type === type).map((choice) => {
    const localColor = choice.defaultKey == null ? undefined : localColors.get(choice.defaultKey);
    return {
      syncId: choice.syncId ?? `default:${choice.defaultKey}`,
      serverId: choice.categoryId, serverVersion: null, name: choice.name, type, defaultKey: choice.defaultKey,
      nameOverrides: {}, sortOrder: 0, iconColor: localColor === undefined ? choice.color ?? null : localColor,
      iconKey: choice.iconKey ?? DEFAULT_CATEGORIES.find(({ key }) => key === choice.defaultKey)?.iconKey
        ?? getOtherCategoryIconKey(type),
    };
  });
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
  const offline = useOffline();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const [newSharedId] = useState(randomUUID);
  const commands = useRef(new Map<string, string>());
  const { translations, locale, language } = useLanguage();
  const colors = useThemeColors();

  const retained = entry?.retained;
  const [customTitle, setCustomTitle] = useState<string | null>(entry?.title ?? null);
  const [accountFormVisible, setAccountFormVisible] = useState(false);
  const [accountOptionsRevision, setAccountOptionsRevision] = useState(0);
  const [calculatorVisible, setCalculatorVisible] = useState(false);
  const { width: screenWidth } = useWindowDimensions();
  const [amount, setAmount] = useState(retained?.amount ?? '');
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
  const ownedSharedAccount = shared !== undefined && userId !== undefined
    && String(shared.account.ownerId) === userId;
  const readOnly = shared !== undefined && !ownedSharedAccount && !(ownEntry ? permissions?.ownOperations : permissions?.otherOperations);

  const [accounts, setAccounts] = useState<Account[]>(retained
    ? [{ ...retained.originalAccount, ownerUsername: undefined }] : []);
  const [localAccountIds, setLocalAccountIds] = useState<Set<string>>(() => new Set());
  const [moveGroups, setMoveGroups] = useState<number[]>([]);
  const [moveTargets, setMoveTargets] = useState<{ date: string; choices: Map<string, MoveChoice>; possible: Set<string> }>();
  const [sharedChoices, setSharedChoices] = useState<SharedChoice[]>([]);
  const [personalMoveAccounts, setPersonalMoveAccounts] = useState<Account[]>([]);
  const [personalMoveCategories, setPersonalMoveCategories] = useState<Category[]>([]);
  const [localCategoryColors, setLocalCategoryColors] = useState<ReadonlyMap<string, Category['iconColor']>>(() => new Map());
  const [personalCategories, setPersonalCategories] = useState<Category[]>([]);
  const [categories, setCategories] = useState<Category[]>(retained ? [retained.originalCategory] : []);
  const [categoryPreviewIds, setCategoryPreviewIds] = useState<string[]>([]);

  const [accountSyncId, setAccountSyncId] = useState<string | null>(
    retained?.originalAccount.syncId ?? null,
  );
  const [categorySyncId, setCategorySyncId] = useState<string | null>(
    retained?.originalCategory.syncId ?? null,
  );

  const [accountExpanded, setAccountExpanded] = useState(false);
  const { outsideTapHandlers, markInsideTouch } = useDismissOnOutsideTap(
    accountExpanded,
    () => setAccountExpanded(false),
  );

  const [status, setStatus] = useState<LoadStatus>(retained ? 'ready' : 'loading');
  const [pendingAction, setPendingAction] =
    useState<'save' | 'delete' | null>(null);
  const saving = pendingAction !== null;
  const savingRef = useRef(false);

  useEffect(() => {
    let active = true;

    async function loadOptions() {
      try {
        if (entry?.retained) {
          const original = entry.retained.originalCategory;
          const local = await getCategories(database, type);
          if (!active) return;
          const choices = local.some((c) => c.syncId === original.syncId) ? local : [original, ...local];
          setCategories(choices);
          setCategoryPreviewIds(getCategoryPreviewIds(choices, original.syncId));
          return;
        }
        const options = shared?.shareId != null ? await readGroupEntryOptions(database, shared.groupId, shared.shareId) : undefined;
        const [
          loadedAccounts,
          localCategories,
          recentUsage,
          originalAccount,
        ] = await Promise.all([
          getAccounts(database),
          getCategories(database, type),
          shared ? Promise.resolve([]) : getRecentEntryUsage(database, type),
          shared ? Promise.resolve(shared.account) : entry
            ? getAccountBySyncId(database, entry.accountSyncId)
            : Promise.resolve(null),
        ]);

        const localColors = new Map<string, Category['iconColor']>();
        for (const { defaultKey, iconColor } of localCategories) {
          if (defaultKey != null) localColors.set(defaultKey, iconColor);
        }
        const available = userId ? await readGroupCache(database).catch(() => undefined) : undefined;
        const relevantGroups = (available?.groups ?? []).filter(({ source }) => source.group.mode === 'ACTIVE');
        const originatingGroup = relevantGroups.find(({ source }) => source.group.id === shared?.groupId);
        const ownedCategories = sharedCategories((originatingGroup?.snapshot?.categories ?? []).map((category) => ({
          ...category, categoryId: category.id,
        })), type, localColors);
        const loadedCategories = shared?.groupEntryId != null ? ownedCategories
          : shared && !ownedSharedAccount ? sharedCategories(options?.categories ?? [], type, localColors) : localCategories;
        const candidates = userId ? listWritableSharedEntryAccounts(available, userId, type,
          ownEntry || (!shared && entry?.createdByUserId == null)) : [];
        const choices = new Map<string, SharedChoice>();
        const localIds = new Set(shared && !ownedSharedAccount ? [] : loadedAccounts.map(({ syncId }) => syncId));
        for (const { groupId, account, categories, unconfirmed } of candidates.sort((a, b) => Number(!!a.unconfirmed) - Number(!!b.unconfirmed))) {
          if (account.accountSyncId === entry?.accountSyncId) continue;
          const key = entry ? `${groupId}:${account.accountSyncId}` : account.accountSyncId;
          if (!entry && (localIds.has(account.accountSyncId) || choices.has(key))) continue;
          choices.set(key, {
            groupId, unconfirmed, shareId: account.id, accountId: account.accountId ?? undefined,
            categories: sharedCategories(categories, type, localColors),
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

        if (entry) {
          for (const { source, snapshot, ownedPermissions } of relevantGroups) {
            const groupId = source.group.id;
            const categories = sharedCategories((snapshot?.categories ?? []).map((category) => ({
              ...category, categoryId: category.id,
            })), type, localColors);
            for (const account of snapshot?.accounts ?? []) {
              const rights = ownedPermissions?.[account.id];
              if (rights && !(ownEntry ? rights.ownOperations : rights.otherOperations)) continue;
              if (account.archivedAt || account.syncId === entry.accountSyncId) continue;
              choices.set(`${groupId}:${account.syncId}`, {
                groupId, accountId: account.id, categories,
                account: {
                  syncId: account.syncId, serverId: account.id, serverVersion: null, name: account.name,
                  currencyCode: account.currencyCode, iconKey: account.iconKey ?? 'cash', iconColor: account.color,
                  balanceMinor: parseAmountToMinor(String(account.balance), currencyFractionDigits(account.currencyCode)) ?? 0,
                  openingBalanceMinor: 0, description: null, archivedAt: account.archivedAt, isHidden: 0,
                },
              });
            }
          }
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

        setPermissions(options?.permissions ?? (shared?.accountId == null ? undefined : originatingGroup?.ownedPermissions?.[shared.accountId]));
        if (shared?.groupEntryId != null && shared.accountId != null && userId) {
          const { groupId, accountId } = shared;
          void withBudgetSession(userId, () => getMyOperationPermissions(groupId, accountId))
            .then((rights) => { if (active) setPermissions(rights); }).catch(() => undefined);
        }
        setLocalCategoryColors(localColors);
        const foreign = [...choices.values()];
        const firstChoice = rankedAccounts.length === 0 ? foreign.find((choice) => !choice.unconfirmed) : undefined;
        const initialCategories = firstChoice?.categories ?? rankedCategories;
        setLocalAccountIds(localIds);
        setPersonalMoveAccounts(shared && !ownedSharedAccount ? loadedAccounts.filter((a) => a.syncId !== entry?.accountSyncId) : []);
        setPersonalMoveCategories(localCategories);
        setSharedChoices(foreign);
        setMoveGroups([...new Set([...(shared ? [shared.groupId] : []), ...foreign.map((choice) => choice.groupId)])]);
        const accountOptions = new Map(rankedAccounts.map((account) => [account.syncId, account]));
        for (const { account } of foreign) {
          if (!accountOptions.has(account.syncId)) accountOptions.set(account.syncId, account);
        }
        setAccounts([...accountOptions.values()]);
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
          shared?.groupEntryId != null
            ? initialCategories.find(({ serverId }) => serverId === shared.groupCategoryId)?.syncId ?? null
            : shared && entry?.sharedScope?.categoryDefaultKey
            ? ownedSharedAccount
              ? initialCategories.find(({ defaultKey }) => defaultKey === entry.sharedScope?.categoryDefaultKey)?.syncId ?? null
              : `default:${entry.sharedScope.categoryDefaultKey}`
            : entry?.categorySyncId ?? initialCategories[0]?.syncId ?? null,
        );

        setStatus('ready');
      } catch {
        if (__DEV__) console.warn('Failed to load entry options');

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
  }, [database, type, entry, ownEntry, ownedSharedAccount, shared, accountOptionsRevision, userId, withBudgetSession]);

  const moveInstant = Number.isFinite(dateTime.getTime())
    ? new Date(Math.floor(dateTime.getTime() / 1000) * 1000).toISOString() : '';
  useEffect(() => {
    if (offline) {
      const reset = setTimeout(() => setMoveTargets(undefined), 0);
      return () => clearTimeout(reset);
    }
    if (!entry || !userId || readOnly || !moveInstant || !moveGroups.length) return;
    let active = true;
    const timeout = setTimeout(() => {
      void withBudgetSession(userId, async () => {
        const choices = new Map<string, MoveChoice>();
        const possible = new Set<string>();
        for (const groupId of moveGroups) {
          const options = await listEntryMoveTargetOptions(groupId, entry.syncId, moveInstant, shared?.groupId).catch(() => undefined);
          if (!options) {
            for (const choice of sharedChoices) if (choice.groupId === groupId) possible.add(choice.account.syncId);
            continue;
          }
          const optionsById = new Map(options.map((option) => [option.accountSyncId, option]));
          for (const account of personalMoveAccounts) {
            if (groupId !== shared?.groupId) continue;
            if (account.serverId == null || !personalMoveCategories.length || choices.has(account.syncId)
                || !optionsById.get(account.syncId)?.availableOnDate) continue;
            possible.add(account.syncId);
            choices.set(account.syncId, { groupId, accountId: account.serverId, account, categories: personalMoveCategories });
          }
          for (const choice of sharedChoices) {
            const option = optionsById.get(choice.account.syncId);
            if (choice.groupId !== groupId || !option || choices.has(choice.account.syncId)) continue;
            possible.add(choice.account.syncId);
            const categories = (choice.categories.length && !choice.unconfirmed) || choice.shareId == null ? choice.categories
              : sharedCategories(await listSharedEntryCategories({ groupId, shareId: choice.shareId }).catch(() => []), entry.type, localCategoryColors);
            if (!categories.length) continue;
            if (option.availableOnDate) choices.set(choice.account.syncId, { ...choice, categories });
          }
        }
        if (active) setMoveTargets({ date: moveInstant, choices, possible });
      }).catch(() => {
        if (active) setMoveTargets(undefined);
      });
    }, 120);
    return () => { active = false; clearTimeout(timeout); };
  }, [offline, shared?.groupId, personalMoveAccounts, personalMoveCategories, entry, localCategoryColors, moveInstant, moveGroups, readOnly, sharedChoices, userId, withBudgetSession]);

  const currentMoveTargets = moveTargets?.date === moveInstant ? moveTargets : undefined;
  const eligibleMoves = currentMoveTargets?.choices;
  function isPersonalDestination(syncId: string) {
    return (!shared || ownedSharedAccount) && localAccountIds.has(syncId);
  }

  const personalDestination = accountSyncId !== null && isPersonalDestination(accountSyncId);
  const moveChoice = accountSyncId && !personalDestination ? eligibleMoves?.get(accountSyncId) : undefined;
  const visibleAccountOptions = entry ? accounts.filter(({ syncId }) =>
    syncId === entry.accountSyncId || (!readOnly && (isPersonalDestination(syncId)
      || personalMoveAccounts.some((account) => account.syncId === syncId)
      || offline || !moveTargets || moveTargets.possible.has(syncId)))) : accounts;
  const unavailableAccounts = new Set(visibleAccountOptions.filter(({ syncId }) =>
    !isPersonalDestination(syncId) && (offline || (entry ? syncId !== entry.accountSyncId && !eligibleMoves?.has(syncId)
      : sharedChoices.some((choice) => choice.account.syncId === syncId && choice.unconfirmed)))).map(({ syncId }) => syncId));
  const pendingDestination = Boolean(accountSyncId && accountSyncId !== entry?.accountSyncId
    && !personalDestination && (offline || (entry ? !moveChoice : unavailableAccounts.has(accountSyncId))));
  const requiresConnection = !personalDestination || Boolean(retained || (shared && !ownedSharedAccount));

  const activeShare = shared ?? (!entry ? sharedChoices.find(({ account }) => account.syncId === accountSyncId) : undefined);
  const selectedAccount = accounts.find((account) => account.syncId === accountSyncId);
  const foreignOwner = retained || isDeletedUser(selectedAccount?.ownerUsername)
    ? translations.sharing.deletedUser
    : String(selectedAccount?.ownerId) !== userId ? selectedAccount?.ownerUsername : undefined;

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
    if (savingRef.current || readOnly || pendingDestination || (offline && requiresConnection)) {
      return;
    }

    if (!selectedAccount) {
      showFormError(translations.entries.entryOptionsRequired);
      return;
    }

    if (entry && selectedAccount.syncId !== entry.accountSyncId && !isPersonalDestination(selectedAccount.syncId) && !moveChoice) {
      showFormError(translations.sharing.moveUnavailable);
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

    const amountToParse = /\.\d+$/.test(normalizedAmount)
      ? normalizedAmount.replace(/0+$/, '').replace(/\.$/, '')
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

    const moveDate = summaryBounds({ from: dateTime }).from!;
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

      if (entry && retained) {
        if (!userId) throw new Error('Session unavailable');
        const changed = categorySyncId !== retained.originalCategory.syncId;
        if (changed && selectedCategory?.serverId == null) {
          showFormError(translations.sharing.syncFirst);
          return;
        }
        await withBudgetSession(userId, (headers) => correctRetained(retained, 'ENTRY', entry.syncId, headers, {
          title: title.trim(), amount: amountToParse, dateTime: moveDate, description,
          categorySyncId: changed ? categorySyncId : undefined,
        }));
      } else if (entry && moveChoice && selectedAccount.syncId !== entry.accountSyncId) {
        const category = moveChoice.categories.find((option) => option.syncId === categorySyncId
          || (option.defaultKey && option.defaultKey === selectedCategory?.defaultKey));
        if (!category) {
          showFieldError('category', translations.categories.entryCategoryRequired);
          return;
        }
        if (!userId || entry.serverVersion == null || moveChoice.accountId == null) {
          throw new Error('Shared account options unavailable');
        }
        const digits = String(amountMinor).padStart(fractionDigits + 1, '0');
        const payload = {
          expectedVersion: entry.serverVersion, targetAccountId: moveChoice.accountId,
          categoryId: category.syncId.startsWith('default:') ? null : category.serverId,
          defaultKey: category.serverId == null ? category.defaultKey : null,
          edit: { title: title.trim(), amount: fractionDigits === 0 ? digits : `${digits.slice(0, -fractionDigits)}.${digits.slice(-fractionDigits)}`,
            dateTime: moveDate, offsetMinutes: -dateTime.getTimezoneOffset(), description },
        };
        await withBudgetSession(userId, (headers) => moveSharedEntry(moveChoice.groupId, entry.syncId,
          commandId(JSON.stringify([shared?.groupId, moveChoice.groupId, entry.syncId, payload])), payload, headers, shared?.groupId));
      } else if (!personalDestination && shared?.groupEntryId != null && entry) {
        const { groupId, groupEntryId, accountId } = shared;
        if (!userId || entry.serverVersion == null || accountId == null || selectedCategory?.serverId == null) {
          showFormError(translations.sharing.syncFirst);
          return;
        }
        const digits = String(amountMinor).padStart(fractionDigits + 1, '0');
        const payload = {
          expectedVersion: entry.serverVersion, title: title.trim(), type, dateTime: moveDate,
          amount: fractionDigits === 0 ? digits : `${digits.slice(0, -fractionDigits)}.${digits.slice(-fractionDigits)}`,
          description, accountId, categoryId: selectedCategory.serverId,
        };
        await withBudgetSession(userId, (headers) =>
          saveGroupOwnedEntry(groupId, groupEntryId, commandId(JSON.stringify(payload)), payload, headers));
      } else if (!personalDestination && activeShare?.shareId != null) {
        const category = categories.find((option) => option.syncId === categorySyncId);
        if (!userId || !category) throw new Error('Shared account options unavailable');
        const digits = String(amountMinor).padStart(fractionDigits + 1, '0');
        const payload = {
          syncId: entry?.syncId ?? newSharedId, expectedVersion: entry?.serverVersion ?? null,
          title: title.trim(), type,
          amount: fractionDigits === 0 ? digits : `${digits.slice(0, -fractionDigits)}.${digits.slice(-fractionDigits)}`,
          dateTime: moveDate, offsetMinutes: -dateTime.getTimezoneOffset(),
          description, categoryId: category.defaultKey ? null : category.serverId, defaultKey: category.defaultKey,
        };
        await withBudgetSession(userId, (headers) => saveSharedEntry({ groupId: activeShare.groupId, shareId: activeShare.shareId! }, entry?.syncId,
          commandId(JSON.stringify([activeShare.groupId, activeShare.shareId, payload])), payload, headers));
      } else if (entry) {
        await updateEntry(database, entry.syncId, { ...input, timedSync: true });
      } else {
        await createEntry(database, { ...input, timedSync: true });
      }
    } catch (error) {
      if (__DEV__) console.warn('Failed to save entry');

      showFormError(sharedError(error, translations.entries.saveEntryError));
      return;
    } finally {
      savingRef.current = false;
      setPendingAction(null);
      onSavingChange?.(false);
    }

    if (requiresConnection) refresh();
    playCompletionFeedback();
    onSaved();
  }

  async function removeEntry() {
    if (!entry || savingRef.current || readOnly) {
      return;
    }

    const deleteOnline = Boolean(retained || (shared && !ownedSharedAccount));
    if (offline && deleteOnline) return;
    savingRef.current = true;
    setPendingAction('delete');
    onSavingChange?.(true);

    try {
      if (retained) {
        if (!userId) throw new Error('Session unavailable');
        await withBudgetSession(userId, (headers) => correctRetained(retained, 'ENTRY', entry.syncId, headers));
      } else if (deleteOnline && shared?.groupEntryId != null) {
        const { groupEntryId, groupId } = shared;
        const version = entry.serverVersion;
        if (!userId || version == null) throw new Error('Group entry version unavailable');
        await withBudgetSession(userId, (headers) =>
          deleteGroupOwnedEntry(groupId, groupEntryId, commandId(`delete:${version}`), version, headers));
      } else if (deleteOnline && shared?.shareId != null) {
        const version = entry.serverVersion;
        if (!userId || version == null) throw new Error('Shared entry version unavailable');
        await withBudgetSession(userId, (headers) => deleteSharedEntry({ groupId: shared.groupId, shareId: shared.shareId! }, entry.syncId, version,
          commandId(`delete:${version}`), headers));
      } else {
        await deleteEntry(database, entry.syncId, true);
      }
    } catch (error) {
      if (__DEV__) console.warn('Failed to delete entry');
      showFormError(sharedError(error, translations.entries.deleteEntryError));
      return;
    } finally {
      savingRef.current = false;
      setPendingAction(null);
      onSavingChange?.(false);
    }

    if (deleteOnline) refresh();
    playCompletionFeedback();
    onSaved();
  }

  function confirmDeleteEntry() {
    if (!entry || savingRef.current || readOnly) {
      return;
    }

    showAlert(translations.entries.deleteEntryConfirmation(entry.title), undefined, [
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
                  accounts={visibleAccountOptions}
                  selectedAccount={selectedAccount}
                  value={accountSyncId}
                  expanded={accountExpanded}
                  onExpandedChange={setAccountExpanded}
                  onTouchInside={markInsideTouch}
                  onChange={(syncId) => {
                    setAccountSyncId(syncId);
                    const next = (entry ? (isPersonalDestination(syncId) ? undefined : eligibleMoves?.get(syncId))
                      : sharedChoices.find(({ account }) => account.syncId === syncId))?.categories ?? personalCategories;
                    if (next !== categories) {
                      const match = next.find((item) => item.syncId === categorySyncId
                        || (item.defaultKey && item.defaultKey === selectedCategory?.defaultKey));
                      setCategories(next);
                      setCategorySyncId(match?.syncId ?? next[0]?.syncId ?? null);
                      setCategoryPreviewIds(getCategoryPreviewIds(next, match?.syncId));
                    }
                    clearError('amount');
                  }}
                  disabledAccountIds={unavailableAccounts}
                  disabled={saving || visibleAccountOptions.length <= 1}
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
                  renderCreateForm={activeShare || retained || moveChoice ? undefined : (onCreated, onCancel) => (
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
                disabled={saving || readOnly || pendingDestination || (offline && requiresConnection)}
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
                disabled={saving || readOnly || (offline && Boolean(retained || (shared && !ownedSharedAccount)))}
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