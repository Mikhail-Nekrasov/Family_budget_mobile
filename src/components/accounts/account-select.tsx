import { isDeletedUser } from '@/utils/deleted-user';
import { useBudgetAuth } from '@/components/budget-auth';
import { OperationAuthorBadge } from '@/components/groups/operation-author-badge';
import { useThemeColors } from '@/hooks/use-theme-colors';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { IconBadge } from '@/components/icons/icon-badge';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import { formatMoney, getCurrencySymbol } from '@/utils/format-money';
import { playSelectionFeedback } from '@/utils/haptic-feedback';

type AccountSelectProps = {
  accounts: readonly Account[];
  value: string | null;
  label?: string;
  selectedAccount?: Account;
  onChange: (syncId: string) => void;
  disabled?: boolean;
  disabledAccountIds?: ReadonlySet<string>;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onTouchInside: () => void;
};

export function AccountSelect({
  accounts,
  value,
  label,
  selectedAccount: selected,
  onChange,
  disabled = false,
  disabledAccountIds,
  expanded,
  onExpandedChange,
  onTouchInside,
}: AccountSelectProps) {
  const { translations, locale } = useLanguage();
  const colors = useThemeColors();
  const { user } = useBudgetAuth();

  const selectedAccount = selected ?? accounts.find(
    (account) => account.syncId === value,
  );

  function formatBalance(account: Account): string {
    if (account.balanceVisible === false) return `****** ${getCurrencySymbol(account.currencyCode)}`;
    return formatMoney(
      account.balanceMinor,
      account.currencyCode,
      locale,
    );
  }

  function accountName(account: Account) {
    if (isDeletedUser(account.ownerUsername)) return account.name;
    return account.ownerUsername && String(account.ownerId) !== user?.userId ? `${account.name} (${account.ownerUsername})` : account.name;
  }

  function accountIcon(account: Account) {
    return <View>
      <IconBadge kind="account" iconKey={account.iconKey} color={account.iconColor} size={32} />
      <OperationAuthorBadge id={account.ownerId} name={account.ownerUsername} />
    </View>;
  }

  function selectAccount(syncId: string) {
    if (syncId !== value) playSelectionFeedback();
    onChange(syncId);
    onExpandedChange(false);
  }

  return (
    <View onTouchStartCapture={onTouchInside}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          selectedAccount
            ? `${label ?? translations.accounts.entryAccount}: ${selectedAccount.name}, ${selectedAccount.currencyCode}`
            : label ?? translations.accounts.selectAccount
        }
        accessibilityState={{
          expanded: expanded && !disabled,
          disabled,
        }}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          onExpandedChange(!expanded);
        }}
        style={({ pressed }) => [
          styles.field,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
          },
        ]}
      >
        {selectedAccount && accountIcon(selectedAccount)}

        <Text
          numberOfLines={1}
          style={[
            styles.name,
            { color: colors.textPrimary },
          ]}
        >
          {selectedAccount ? accountName(selectedAccount) : translations.accounts.selectAccount}
        </Text>

        {selectedAccount && (
          <Text
            style={[
              styles.balance,
              { color: colors.textPrimary },
            ]}
          >
            {formatBalance(selectedAccount)}
          </Text>
        )}

        <Text
          accessible={false}
          style={[
            styles.arrow,
            { color: colors.accent },
          ]}
        >
          {expanded && !disabled ? '▴' : '▾'}
        </Text>
      </Pressable>

      {expanded && !disabled && (
        <ScrollView
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
          style={[
            styles.dropdown,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          {accounts.map((account) => {
            const selected = account.syncId === value;
            const unavailable = disabledAccountIds?.has(account.syncId) ?? false;

            return (
              <Pressable
                key={account.syncId}
                accessibilityRole="radio"
                accessibilityLabel={
                  `${accountName(account)}, ${account.currencyCode}`
                }
                accessibilityState={{ checked: selected, disabled: unavailable }}
                disabled={unavailable}
                onPress={() => selectAccount(account.syncId)}
                style={({ pressed }) => [
                  styles.option,
                  {
                    backgroundColor: selected
                      ? colors.selectedBackground
                      : 'transparent',
                    opacity: unavailable ? 0.45 : pressed ? 0.75 : 1,
                  },
                ]}
              >
                {accountIcon(account)}

                <Text
                  numberOfLines={2}
                  style={[
                    styles.name,
                    {
                      color: selected
                        ? colors.accent
                        : colors.textPrimary,
                    },
                  ]}
                >
                  {accountName(account)}
                </Text>

                <Text
                  style={[
                    styles.balance,
                    { color: colors.textPrimary },
                  ]}
                >
                  {formatBalance(account)}
                </Text>

                <Text
                  accessible={false}
                  style={[
                    styles.check,
                    { color: colors.accent },
                  ]}
                >
                  {selected ? '✓' : ''}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  name: {
    flex: 1,
    fontSize: 16,
  },
  arrow: {
    fontSize: 20,
  },
  dropdown: {
    maxHeight: 240,
    marginTop: 6,
    borderWidth: 1,
    borderRadius: 12,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  check: {
    width: 20,
    textAlign: 'center',
    fontSize: 18,
  },
  balance: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});