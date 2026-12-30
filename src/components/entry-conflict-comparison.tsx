import { InfoMessage } from '@/components/info-message';
import { conflictDate } from '@/utils/conflict-date';
import { View } from 'react-native';

import { ConflictComparison } from '@/components/conflict-comparison';
import { languages, type Language } from '@/i18n/languages';
import { mergeEntryVersions, type EntryConflictVersion, type EntrySyncConflict } from '@/services/entry-sync-conflict';
import { currencyFractionDigits } from '@/utils/money';

const fields = ['title', 'amountMinor', 'dateTime', 'description', 'accountSyncId', 'categorySyncId'] as const;

function displayValue(
  value: EntryConflictVersion & { currencyCode?: string; accountName?: string; categoryName?: string },
  field: typeof fields[number],
  locale: string,
) {
  if (field === 'accountSyncId') return value.accountName ?? value.accountSyncId;
  if (field === 'categorySyncId') return value.categoryName ?? value.categorySyncId;
  if (field === 'amountMinor' && value.currencyCode) {
    return new Intl.NumberFormat(locale, { currency: value.currencyCode, style: 'currency' })
      .format(value.amountMinor / 10 ** currencyFractionDigits(value.currencyCode));
  }
  return value[field] ?? '—';
}

export function EntryConflictComparison({
  conflict, username, language, locale, color, onResolve,
}: {
  conflict: EntrySyncConflict;
  username: string;
  language: Language;
  locale: string;
  color: string;
  onResolve: (choice: 'server' | 'local') => Promise<void>;
}) {
  const translations = languages[language].messages;
  const text = translations.synchronization.entry;
  const { local, server, base, localDeleted } = conflict;
  const localPreview = mergeEntryVersions(conflict, 'local')?.merged;
  const serverPreview = mergeEntryVersions(conflict, 'server')?.merged;

  function enrich(value: EntryConflictVersion) {
    const account = value.accountSyncId === local.accountSyncId ? local : server;
    const category = value.categorySyncId === local.categorySyncId ? local : server;
    return { ...value, currencyCode: account?.currencyCode,
      accountName: account?.accountName, categoryName: category?.categoryName };
  }
  const left = localPreview ? enrich(localPreview) : local;
  const right = serverPreview ? enrich(serverPreview) : server;
  const different = fields.filter((field) => localDeleted || !right || left[field] !== right[field]);
  const dates = [...new Set([local.dateTime, server?.dateTime].filter(Boolean)
    .map((date) => conflictDate(date, locale)))].join(' / ');
  return (
    <View style={{ gap: 12 }}>
      <ConflictComparison language={language} color={color} title={`${local.type === 'EXPENSE'
          ? translations.entries.typeLabels.EXPENSE
          : translations.entries.typeLabels.INCOME} · ${local.title} · ${dates}`}
        localInfo={`${username}${localDeleted ? ` · ${text.deleted}` : ''}`}
        serverInfo={server ? server.editor ?? text.unknown : text.remoteDeleted}
        rows={different.map((field) => ({
          label: text[field],
          local: localDeleted ? '—' : displayValue(left, field, locale),
          server: right ? displayValue(right, field, locale) : '—',
        }))}
        canKeepLocal={Boolean(server || !localDeleted)} onResolve={onResolve} />
      {server && !base && !localDeleted && <InfoMessage tone="warning">{text.missingBase}</InfoMessage>}
      {!server && <InfoMessage>{text.copy}</InfoMessage>}
    </View>
  );
}
