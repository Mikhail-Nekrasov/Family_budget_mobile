import { InfoMessage } from '@/components/info-message';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { languages, type Language } from '@/i18n/languages';

export type ConflictComparisonRow = { key?: string; label?: string; local: ReactNode; server: ReactNode };

export function ConflictComparison({ language, color, title, rows, localInfo, serverInfo,
  canKeepLocal = true, onResolve }: {
  language: Language; color: string; title?: string; rows: ConflictComparisonRow[];
  localInfo?: string; serverInfo?: string; canKeepLocal?: boolean;
  onResolve: (choice: 'local' | 'server') => Promise<void>;
}) {
  const translations = languages[language].messages;
  const text = translations.synchronization.comparison;
  const [choice, setChoice] = useState<'local' | 'server' | null>(null);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);
  async function resolve(next: 'local' | 'server') {
    if (saving.current) return;
    saving.current = true;
    setChoice(next);
    setFailed(false);
    try { await onResolve(next); } catch { setFailed(true); } finally {
      saving.current = false;
      setChoice(null);
    }
  }
  return (
    <View style={styles.container}>
      {title && <Text style={[styles.title, { color }]}>{title}</Text>}
      <ComparisonTable headings={text} color={color} rows={rows} localInfo={localInfo} serverInfo={serverInfo} />
      <Text style={[styles.title, styles.choose, { color }]}>{text.choose}</Text>
      <View style={styles.row}>
        {(['local', 'server'] as const).map((side) => (
          <View key={side} style={styles.action}>
            {(side === 'server' || canKeepLocal) && <AppButton nativeGlass compact keepTitleCentered
              title={side === 'local' ? text.chooseLocal : text.chooseServer}
              disabled={choice !== null} loading={choice === side} onPress={() => void resolve(side)} />}
          </View>
        ))}
      </View>
      {failed && <InfoMessage tone="error">{text.failed}</InfoMessage>}
    </View>
  );
}

export function ComparisonTable({ headings, color, rows, localInfo, serverInfo }: {
  headings: { local: string; server: string };
  color: string;
  rows: ConflictComparisonRow[];
  localInfo?: string;
  serverInfo?: string;
}) {
  const colors = useThemeColors();
  const card = { backgroundColor: colors.surface, borderColor: colors.border };
  return (
    <View>
      <View style={styles.row}>
        {(['local', 'server'] as const).map((side) => (
          <View key={side} style={[styles.cell, styles.top, card]}>
            <Text style={[styles.title, { color }]}>{headings[side]}</Text>
            {(side === 'local' ? localInfo : serverInfo) && (
              <Text style={{ color }}>{side === 'local' ? localInfo : serverInfo}</Text>
            )}
          </View>
        ))}
      </View>
      {rows.map((row) => (
        <View key={row.key ?? row.label} style={styles.row}>
          {(['local', 'server'] as const).map((side) => (
            <View key={side} style={[styles.cell, card]}>
              {row.label && <Text style={[styles.label, { color }]}>{row.label}</Text>}
              {typeof row[side] === 'string' || typeof row[side] === 'number'
                ? <Text selectable style={{ color }}>{row[side]}</Text> : row[side]}
            </View>
          ))}
        </View>
      ))}
      <View style={styles.row}>
        {(['local', 'server'] as const).map((side) => (
          <View key={side} style={[styles.cell, styles.bottom, card]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 12 },
  cell: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 10,
    borderLeftWidth: 1, borderRightWidth: 1, gap: 8 },
  top: { borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  bottom: { paddingVertical: 4, borderBottomWidth: 1, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  action: { flex: 1, minWidth: 0 },
  choose: { textAlign: 'center', marginTop: 4 },
  title: { fontSize: 16, fontWeight: '600' },
  label: { fontWeight: '600' },
});
