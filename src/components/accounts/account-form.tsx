import type { OperationPermissions } from '@/api/api-groups';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { formStyles } from '@/components/form-styles';
import { FormHeader } from '@/components/form-header';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountIcon } from '@/components/accounts/account-icon';
import { AppButton } from '@/components/app-button';
import { AppSwitch } from '@/components/app-switch';
import { CompactIconSelect } from '@/components/compact-icon-select';
import { FieldError } from '@/components/field-error';
import { IconColorSelect } from '@/components/icons/icon-color-select';
import { ScreenBackground } from '@/components/screen-background';
import {
  ACCOUNT_CURRENCY_SYMBOLS,
  ACCOUNT_ICON_KEYS,
} from '@/constants/account-icons';
import { CURRENCY_CODES } from '@/constants/currencies';
import { DEFAULT_ACCOUNT_ICON_COLOR } from '@/constants/icon-colors';
import { useDismissOnOutsideTap } from '@/hooks/use-dismiss-on-outside-tap';
import { useFormErrors } from '@/hooks/use-form-errors';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import {
  archiveAccount,
  canDeleteLocalAccount,
  createAccount,
  deleteLocalAccount,
  restoreAccount,
  updateAccount
} from '@/repositories/account-repository';
import { playCompletionFeedback } from '@/utils/haptic-feedback';
import { parseAmountToMinor } from '@/utils/money';
import { formatAmountInput, stripAmountGrouping } from '@/utils/format-amount-input';

type SharedAccountView = {
  title: string;
  balanceLabel: string;
  permissions?: OperationPermissions;
  saveDisplay: (hidden: boolean, archived: boolean) => Promise<void>;
};

type Props = {
  sharedView?: SharedAccountView;
  account?: Account;
  onSaved: () => void;
  onCancel: () => void;
};

export function AccountForm({ account, onSaved, onCancel, sharedView }: Props) {
  const bottomInset = useSafeAreaInsets().bottom;
  const database = useSQLiteContext();
  const { translations } = useLanguage();

  const [name, setName] = useState(account?.name ?? '');

  const [currencyCode, setCurrencyCode] = useState(
    account?.currencyCode ?? 'EUR',
  );

  const [currencyExpanded, setCurrencyExpanded] = useState(false);

  const { outsideTapHandlers, markInsideTouch } = useDismissOnOutsideTap(
    currencyExpanded,
    () => setCurrencyExpanded(false),
  );

  const nameRef = useRef<ComponentRef<typeof TextInput>>(null);

  const openingBalanceRef =
    useRef<ComponentRef<typeof TextInput>>(null);

  const {
    errors,
    clearError,
    showFieldError,
    showFormError,
  } = useFormErrors<'name' | 'openingBalance'>();

  const [description, setDescription] = useState(
    account?.description ?? '',
  );
  const [openingBalance, setOpeningBalance] = useState('0');
  const [hidden, setHidden] = useState(account?.isHidden === 1);
  const [iconKey, setIconKey] = useState(
    account?.iconKey ?? 'cash',
  );
  const [iconColor, setIconColor] = useState(
    account ? account.iconColor : DEFAULT_ACCOUNT_ICON_COLOR,
  );
  const [pendingAction, setPendingAction] =
    useState<'save' | 'delete' | 'archive' | 'restore' | null>(null);
  const saving = pendingAction !== null;

  const savingRef = useRef(false);
  const colors = useThemeColors();

  const palette = {
        background: colors.background,
        card: colors.surface,
        text: colors.textPrimary,
        border: colors.border,
        accent: colors.accent,
        error: colors.danger,
      };

  const inputStyle = [
    styles.input,
    {
      color: palette.text,
      backgroundColor: palette.card,
      borderColor: palette.border,
    },
  ];

  const [canDelete, setCanDelete] = useState(false);
  const accountSyncId = account?.syncId;
  const viewingSharedAccount = Boolean(sharedView);

  useEffect(() => {
    let active = true;

    async function checkDeletion() {
      if (!accountSyncId || viewingSharedAccount) {
        return;
      }

      try {
        const allowed = await canDeleteLocalAccount(
          database,
          accountSyncId,
        );

        if (active) {
          setCanDelete(allowed);
        }
      } catch (error) {
        console.warn('Failed to check account deletion', error);

        if (active) {
          setCanDelete(false);
        }
      }
    }

    void checkDeletion();

    return () => {
      active = false;
    };
  }, [database, accountSyncId, viewingSharedAccount]);

  async function saveAccount() {
    if (savingRef.current) {
      return;
    }

    if (name.trim().length === 0) {
      showFieldError(
        'name',
        translations.accounts.accountNameRequired,
        nameRef,
      );
      return;
    }

    const fractionDigits = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currencyCode,
    }).resolvedOptions().maximumFractionDigits ?? 2;

    const openingBalanceMinor = account
      ? account.openingBalanceMinor
      : parseAmountToMinor(openingBalance, fractionDigits);

    if (openingBalanceMinor === null) {
      showFieldError(
        'openingBalance',
        translations.common.invalidAmount,
        openingBalanceRef,
      );
      return;
    }

    savingRef.current = true;
    setPendingAction('save');

    try {
      if (sharedView) {
        await sharedView.saveDisplay(hidden, account?.archivedAt != null);
      } else if (account) {
        await updateAccount(database, account.syncId, {
          name,
          description,
          iconKey,
          iconColor,
          isHidden: hidden ? 1 : 0,
        });
      } else {
        await createAccount(database, {
          name,
          description,
          currencyCode,
          iconKey,
          iconColor,
          isHidden: hidden ? 1 : 0,
          openingBalanceMinor,
        });
      }
    } catch (error) {
      console.warn('Failed to save account', error);

      showFormError(translations.accounts.saveAccountError);
      return;
    } finally {
      savingRef.current = false;
      setPendingAction(null);
    }

    playCompletionFeedback();
    onSaved();
  }

  async function changeAccount(
    action: 'archive' | 'restore' | 'delete',
  ) {
    if (!account || savingRef.current) {
      return;
    }

    const actions = {
      archive: archiveAccount,
      restore: restoreAccount,
      delete: deleteLocalAccount,
    };

    savingRef.current = true;
    setPendingAction(action);

    try {
      if (sharedView && action !== 'delete') {
        await sharedView.saveDisplay(hidden, action === 'archive');
        onSaved();
        return;
      }
      await actions[action](database, account.syncId);
    } catch (error) {
      console.warn('Failed to change account', error);

      Alert.alert(
        translations.common.error,
        translations.accounts.accountActionError,
      );
      return;
    } finally {
      savingRef.current = false;
      setPendingAction(null);
    }

    if (action === 'delete' || action === 'archive' || action === 'restore') playCompletionFeedback();
    onSaved();
  }

  function confirmDeleteAccount() {
    if (!account || !canDelete || savingRef.current) {
      return;
    }

    Alert.alert(
      translations.accounts.deleteAccountConfirmation(account.name),
      undefined,
      [
        {
          text: translations.common.cancel,
          style: 'cancel',
        },
        {
          text: translations.common.confirmAction,
          style: 'destructive',
          onPress: () => void changeAccount('delete'),
        },
      ],
    );
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen} {...outsideTapHandlers}>
        <FormHeader title={sharedView?.title ?? (account
                ? translations.accounts.editAccount
                : translations.accounts.newAccount)} onBack={onCancel} disabled={saving} />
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

            <Text style={[styles.label, { color: palette.text }]}>
              {translations.accounts.accountName}
            </Text>

            <TextInput
              ref={nameRef}
              accessibilityLabel={translations.accounts.accountName}
              value={name}
              onChangeText={(text) => {
                setName(text);
                clearError('name');
              }}
              editable={!saving && !sharedView}
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              style={[
                inputStyle,
                sharedView && { opacity: 0.6 },
                errors.name && {
                  borderColor: palette.error,
                },
              ]}
            />

            <FieldError message={errors.name} />

            <Text style={[styles.label, { color: palette.text }]}>
              {translations.common.description}
            </Text>

            <TextInput
              accessibilityLabel={translations.common.description}
              value={description}
              onChangeText={setDescription}
              editable={!saving && !sharedView}
              multiline
              textAlignVertical="top"
              style={[inputStyle, styles.description, sharedView && { opacity: 0.6 }]}
            />

            {sharedView && <>
              <Text style={[styles.label, { color: palette.text }]}>{translations.sharing.balanceHeading}</Text>
              <Text style={[inputStyle, { opacity: 0.6 }]}>{sharedView.balanceLabel}</Text>
            </>}
            <View style={styles.balanceCurrencyRow}>
              {!account && (
                <View style={styles.balanceField}>
                  <Text style={[styles.label, { color: palette.text }]}>
                    {translations.accounts.openingBalance}
                  </Text>

                  <TextInput
                    ref={openingBalanceRef}
                    accessibilityLabel={translations.accounts.openingBalance}
                    value={formatAmountInput(openingBalance)}
                    onChangeText={(text) => {
                      setOpeningBalance(stripAmountGrouping(text));
                      clearError('openingBalance');
                    }}
                    editable={!saving && !sharedView}
                    keyboardType="numbers-and-punctuation"
                    autoCorrect={false}
                    style={[
                      inputStyle,
                      errors.openingBalance && {
                        borderColor: palette.error,
                      },
                    ]}
                  />

                  <FieldError message={errors.openingBalance} />
                </View>
              )}
              <View style={styles.currencyColumn}>
                <Text style={[styles.label, { color: palette.text }]}>
                  {translations.common.currency}
                </Text>

                {account ? (
                  <Text
                    style={[
                      styles.currency,
                      { color: palette.text },
                    ]}
                  >
                    {currencyCode}
                  </Text>
                ) : (
                  <View onTouchStartCapture={markInsideTouch}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        `${translations.common.currency}: ${currencyCode}`
                      }
                      accessibilityState={{
                        expanded: currencyExpanded,
                        disabled: saving,
                      }}
                      disabled={saving}
                      onPress={() => {
                        Keyboard.dismiss();
                        setCurrencyExpanded((current) => !current);
                      }}
                      style={[
                        styles.currencyField,
                        {
                          backgroundColor: palette.card,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.currencyCode,
                          { color: palette.text },
                        ]}
                      >
                        {currencyCode}
                      </Text>

                      <Text
                        accessible={false}
                        style={{ color: palette.accent }}
                      >
                        {currencyExpanded ? '▴' : '▾'}
                      </Text>
                    </Pressable>

                    {currencyExpanded && (
                      <ScrollView
                        nestedScrollEnabled
                        keyboardShouldPersistTaps="handled"
                        style={[
                          styles.currencyList,
                          {
                            backgroundColor: palette.card,
                            borderColor: palette.border,
                          },
                        ]}
                      >
                        {CURRENCY_CODES.map((code) => (
                          <Pressable
                            key={code}
                            accessibilityRole="radio"
                            accessibilityLabel={code}
                            accessibilityState={{
                              checked: currencyCode === code,
                              disabled: saving,
                            }}
                            disabled={saving}
                            onPress={() => {
                              setCurrencyCode(code);
                              setCurrencyExpanded(false);
                              clearError('openingBalance');
                            }}
                            style={styles.currencyOption}
                          >
                            <Text
                              style={[
                                styles.currencyCode,
                                {
                                  color: currencyCode === code
                                    ? palette.accent
                                    : palette.text,
                                },
                              ]}
                            >
                              {code}
                            </Text>

                            <Text style={{ color: palette.accent }}>
                              {currencyCode === code ? '✓' : ''}
                            </Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                    )}
                  </View>
                )}
              </View>
              {account && (
                <View style={styles.editHidden}>
                  <AppSwitch label={translations.accounts.hideAccount} value={hidden} onValueChange={setHidden} disabled={saving} />
                </View>
              )}
            </View>

            {!account && (
              <View style={styles.newHidden}>
                <AppSwitch label={translations.accounts.hideAccount} value={hidden} onValueChange={setHidden} disabled={saving} />
              </View>
            )}

            {!sharedView && <>
              <Text style={[styles.label, { color: palette.text }]}>
                {translations.icons.accountIcon}
              </Text>

              <CompactIconSelect
                title={translations.icons.accountIcon}
                options={[
                  ...ACCOUNT_ICON_KEYS.map((key) => ({
                    value: key,
                    label: translations.icons.accountIcons[key],
                  })),
                  ...ACCOUNT_CURRENCY_SYMBOLS.map((symbol) => ({
                    value: `currency:${symbol}`,
                    label: symbol,
                  })),
                ]}
                value={iconKey}
                onChange={setIconKey}
                disabled={saving || Boolean(sharedView)}
                colorSelectedOnly
                getIconBackgroundColor={() => iconColor}
                renderIcon={(key, color, size) => (
                  <AccountIcon
                    iconKey={key}
                    color={color}
                    size={size}
                  />
                )}
              />

              <IconColorSelect
                palette="account"
                value={iconColor}
                onChange={setIconColor}
                disabled={saving || Boolean(sharedView)}
              />
            </>}
            {sharedView?.permissions && <View style={{ gap: 8, marginTop: 16 }}>
              <Text style={[styles.label, { color: palette.text }]}>{translations.sharing.yourPermissions}</Text>
              <View style={[inputStyle, { gap: 6 }]}>
                {sharedView.permissions.ownOperations && <Text style={{ color: palette.text }}>{translations.groups.ownOperations}</Text>}
                {sharedView.permissions.otherOperations && <Text style={{ color: palette.text }}>{translations.groups.otherOperations}</Text>}
                {!sharedView.permissions.ownOperations && !sharedView.permissions.otherOperations &&
                  <Text style={{ color: palette.text }}>{translations.sharing.viewExistingOperations}</Text>}
              </View>
            </View>}

          </ScrollView>
        </KeyboardAvoidingView>
          <View style={[styles.actions, { marginBottom: -Math.min(24, bottomInset) }]}>
            <AppButton
              title={pendingAction === 'save' ? translations.common.saving : translations.common.save}
              variant="primary"
              rightIcon="check"
              loading={pendingAction === 'save'}
              disabled={saving}
              nativeGlass
              onPress={() => void saveAccount()}
            />

            {account && (
              <>
                <AppButton
                  title={
                    account.archivedAt === null
                      ? translations.accounts.archiveAccount
                      : translations.accounts.restoreAccount
                  }
                  rightIcon={account.archivedAt === null ? 'archive' : 'restore'}
                  loading={pendingAction === 'archive' || pendingAction === 'restore'}
                  nativeGlass
                  disabled={saving}
                  onPress={() =>
                    void changeAccount(
                      account.archivedAt === null
                        ? 'archive'
                        : 'restore',
                    )
                  }
                />

                {!sharedView && canDelete && (
                  <AppButton
                    title={translations.accounts.deleteAccount}
                    rightIcon="delete"
                    loading={pendingAction === 'delete'}
                    variant="danger"
                    nativeGlass
                    disabled={saving}
                    onPress={confirmDeleteAccount}
                  />
                )}
              </>
            )}

            <AppButton
              title={translations.common.cancel}
              rightIcon="cancel"
              nativeGlass
              disabled={saving}
              onPress={onCancel}
            />
          </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  ...formStyles,
  balanceCurrencyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  balanceField: {
    flex: 3,
    minWidth: 0,
    gap: 6,
  },
  newHidden: { alignItems: 'flex-end' },
  editHidden: { flex: 3, minWidth: 0, alignSelf: 'center', alignItems: 'flex-end' },
  currencyColumn: {
    flex: 2,
    minWidth: 0,
    gap: 6,
  },
  currency: {
    fontSize: 16,
    paddingVertical: 8,
  },
  iconOptions: {
    flexDirection: 'row',
    gap: 12,
  },
  iconOption: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderWidth: 2,
    borderRadius: 12,
    gap: 6,
  },
  currencyField: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 12,
  },
  currencyCode: {
    fontSize: 16,
    fontWeight: '600',
  },
  currencyList: {
    maxHeight: 220,
    marginTop: 6,
    borderWidth: 1,
    borderRadius: 12,
  },
  currencyOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 14,
  },
});