import { useMemo } from 'react';

import { ImportConflictComparison } from '@/components/import-conflict-comparison';
import { useLanguage } from '@/hooks/use-language';
import type { Preview } from '@/repositories/backup-repository';
import { columns, type Budget, type Row } from '@/services/budget-backup';
import { categoryLabel } from '@/services/budget-workbook';
import type { ImportChoice } from '@/services/import-decisions';
import { currencyFractionDigits } from '@/utils/money';

const kinds = { accounts: 'account', categories: 'category', entries: 'entry', transfers: 'transfer' } as const;

export function BackupComparison({ preview, choices, disabled, onChoose }: {
  preview: Preview;
  choices: readonly ImportChoice[];
  disabled: boolean;
  onChoose: (choices: readonly ImportChoice[]) => void;
}) {
  const { translations: t, language, locale } = useLanguage();
  const { current: localBudget, plan: { mapped, conflicts: pending } } = preview;
  const conflicts = useMemo(() => {
    const d = t.dataManagement;
    const e = t.synchronization.entry;
    const s = t.synchronization.entity;
    const titles = { accounts: s.ACCOUNT, categories: s.CATEGORY, entries: d.operations, transfers: s.TRANSFER };
    const labels = {
      name: s.name, description: e.description, currency_code: t.common.currency, opening_balance_minor: t.accounts.openingBalance,
      icon_key: s.icon_key, icon_color: d.color, is_hidden: d.hidden, archived_at: s.archived_at,
      type: d.type, default_key: e.categorySyncId, name_overrides_json: s.name, title: e.title,
      amount_minor: e.amountMinor, date_time: e.dateTime, account_sync_id: e.accountSyncId, category_sync_id: e.categorySyncId,
      from_account_sync_id: s.from_account_sync_id, to_account_sync_id: s.to_account_sync_id,
      target_amount_minor: s.target_amount_minor, source_currency_code: t.common.currency, target_currency_code: t.common.currency,
    };
    function formatter(budget: Budget) {
      const accounts = new Map(budget.accounts.map(r => [r.sync_id, r]));
      const categories = new Map(budget.categories.map(r => [r.sync_id, r]));
      return (row: Row, key: string) => {
        const value = row[key];
        if (key === 'archived_at') return value ? s.archived : s.active;
        if (key === 'is_hidden') return value ? d.yes : d.no;
        if (key === 'type') return value === 'INCOME' ? t.entries.typeLabels.INCOME : t.entries.typeLabels.EXPENSE;
        if (key === 'date_time') return new Date(String(value)).toLocaleString(locale);
        if (key === 'category_sync_id') {
          const category = categories.get(String(value));
          return category ? categoryLabel(category, language) + ' · ' + category.sync_id.slice(0, 6) : '—';
        }
        if (key.endsWith('account_sync_id')) return String(accounts.get(String(value))?.name ?? '—') + ' · ' + String(value).slice(0, 6);
        if (key === 'name_overrides_json') return Object.entries(JSON.parse(String(value)))
          .map(([lang, name]) => lang + ' · ' + name).join('\n') || '—';
        if (key.endsWith('_minor')) {
          const currency = String(key === 'target_amount_minor' ? row.target_currency_code
            : row.source_currency_code ?? row.currency_code ?? accounts.get(String(row.account_sync_id))?.currency_code);
          return new Intl.NumberFormat(locale, { style: 'currency', currency })
            .format(Number(value) / 10 ** currencyFractionDigits(currency));
        }
        return String(value ?? '—');
      };
    }
    const local = formatter(localBudget);
    const file = formatter(mapped);
    return pending.map(({ table, current, incoming }) => ({
      kind: kinds[table], syncId: incoming.sync_id, title: titles[table],
      rows: () => columns[table].filter(k => k !== 'default_key' && (k !== 'name_overrides_json' || incoming[k] !== current?.[k]))
        .map(k => ({ key: k, label: labels[k], local: local(current!, k), file: file(incoming, k) })),
    }));
  }, [localBudget, mapped, pending, t, language, locale]);
  return <ImportConflictComparison conflicts={conflicts} choices={choices} disabled={disabled} onChoose={onChoose} />;
}
