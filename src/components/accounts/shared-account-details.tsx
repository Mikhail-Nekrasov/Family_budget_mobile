import { updateSharedAccountDisplay, type OperationPermissions, type SharedAccount } from '@/api/api-groups';
import { AccountForm } from '@/components/accounts/account-form';
import { useBudgetAuth } from '@/components/budget-auth';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { useLanguage } from '@/hooks/use-language';
import type { Account } from '@/models/account';
import type { SharedAccountDisplay } from '@/services/shared-account-display';
import { formatMoney, getCurrencySymbol } from '@/utils/format-money';
import { currencyFractionDigits, parseAmountToMinor } from '@/utils/money';
import { useState } from 'react';

export function displayedAccount(share: SharedAccount): { account: Account; hidden: boolean } {
  const balance = !share.balanceVisible || share.balance == null ? null
    : parseAmountToMinor(String(share.balance), currencyFractionDigits(share.currencyCode));
  return {
    hidden: balance === null,
    account: {
      syncId: share.accountSyncId, serverId: share.accountId, serverVersion: null,
      name: share.name, ownerId: share.ownerId, ownerUsername: share.ownerUsername, currencyCode: share.currencyCode, iconKey: share.iconKey ?? 'cash',
      iconColor: share.color ?? null, archivedAt: share.display?.archivedAt ?? null, description: null, isHidden: share.display?.hidden ? 1 : 0,
      balanceMinor: balance ?? 0, openingBalanceMinor: 0,
    },
  };
}

export function SharedAccountDetails({ groupId, share, rights, onClose, onDisplaySaved }: {
  groupId: number; share: SharedAccount; rights?: OperationPermissions; onClose: () => void; onDisplaySaved: (display: SharedAccountDisplay) => void;
}) {
  const { locale, translations } = useLanguage();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const { refresh: refreshBudget } = useBudgetSyncStatus();
  const userId = needsSignIn ? undefined : user?.userId;
  const [{ account, hidden }] = useState(() => displayedAccount(share));

  return (
    <AccountForm account={account} onSaved={onClose} onCancel={onClose} sharedView={{
      title: translations.sharing.viewAccount(share.name, share.ownerUsername),
      permissions: rights,
      balanceLabel: hidden ? `****** ${getCurrencySymbol(account.currencyCode)}` : formatMoney(account.balanceMinor, account.currencyCode, locale),
      saveDisplay: async (hidden, archived) => {
        if (!userId) throw new Error('Budget session is unavailable');
        const updated = await withBudgetSession(userId, (headers) =>
          updateSharedAccountDisplay(groupId, share.id, hidden, archived, headers));
        onDisplaySaved(updated);
        refreshBudget();
      },
    }} />
  );
}
