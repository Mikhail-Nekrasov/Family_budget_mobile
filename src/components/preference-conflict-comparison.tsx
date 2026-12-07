
import { ConflictComparison, type ConflictComparisonRow } from '@/components/conflict-comparison';
import { ConflictIconPreview } from '@/components/conflict-icon-preview';
import { useLanguage } from '@/hooks/use-language';
import type { PreferenceConflict } from '@/services/budget-preferences';

export function PreferenceConflictComparison({ conflict, color, onResolve }: {
  conflict: PreferenceConflict;
  color: string;
  onResolve: (choice: 'local' | 'server') => Promise<void>;
}) {
  const { language, translations } = useLanguage();
  const text = translations.synchronization.preferences;
  const entities = translations.synchronization.preferenceEntities;
  const parts = conflict.key.split(':');
  const kind = (parts[0] === 'order' ? parts[1] : parts[2]) as
    'account' | 'EXPENSE' | 'INCOME' | 'color' | 'hidden' | 'icon';

  function display(value: PreferenceConflict['local']) {
    if (Array.isArray(value)) return value.map((id, index) => `${index + 1}. ${conflict.names[id] ?? id}`).join('\n');
    if (value === null) return text.none;
    if (typeof value === 'boolean') return value ? text.yes : text.no;
    return value;
  }

  function preview(value: PreferenceConflict['local']) {
    if (kind === 'color' || kind === 'icon') {
      return <ConflictIconPreview kind={parts[0] === 'account' ? 'account' : 'category'}
        iconKey={kind === 'icon' && typeof value === 'string' ? value : undefined}
        iconColor={kind === 'color' ? value as string | null : undefined} color={color} />;
    }
    return display(value);
  }

  let rows: ConflictComparisonRow[] = [
    { label: text[kind], local: preview(conflict.local), server: preview(conflict.server) },
  ];
  if (parts[0] === 'order') {
    const local = Array.isArray(conflict.local) ? conflict.local : [];
    const server = Array.isArray(conflict.server) ? conflict.server : [];
    const count = Math.max(local.length, server.length);
    function position(ids: string[], index: number) {
      const id = ids[index];
      return id === undefined ? '—' : `${index + 1}. ${conflict.names[id] ?? id}`;
    }
    if (count > 0) {
      rows = Array.from({ length: count }, (_, index) => ({
        key: `order-position-${index}`,
        label: index === 0 ? text[kind] : undefined,
        local: position(local, index),
        server: position(server, index),
      }));
    }
  }

  return <ConflictComparison language={language} color={color}
    title={conflict.name ? `${entities[parts[0] as keyof typeof entities]} ${conflict.name} · ${text[kind]}` : text[kind]}
    rows={rows}
    onResolve={onResolve} />;
}
