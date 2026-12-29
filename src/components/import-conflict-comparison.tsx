import { useState } from 'react';
import { Switch, Text, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { ComparisonTable, type ConflictComparisonRow } from '@/components/conflict-comparison';
import { showAlert } from '@/components/show-alert';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { importDecisions, type ImportChoice, type ImportConflict } from '@/services/import-decisions';

type Comparison = ImportConflict & {
  title: string;
  rows: () => (Omit<ConflictComparisonRow, 'server'> & { file: ConflictComparisonRow['server'] })[];
};

// The parent keeps staged decisions when the comparison screen is revisited.
export function ImportConflictComparison({ conflicts, choices, disabled, onChoose }: {
  conflicts: readonly Comparison[];
  choices: readonly ImportChoice[];
  disabled: boolean;
  onChoose: (choices: readonly ImportChoice[]) => void;
}) {
  const { translations: { importComparison: labels, common } } = useLanguage();
  const { textPrimary: color } = useThemeColors();
  const [all, setAll] = useState(false);
  const item = conflicts[choices.length];
  const remaining = conflicts.length - choices.length;
  if (!item) return null;

  function choose(choice: ImportChoice) {
    function apply() {
      const next = importDecisions(conflicts, choices, choice, all);
      onChoose(next);
    }
    if (!all || remaining === 1) return apply();
    const action = choice === 'current' ? labels.keep : labels.useFile;
    showAlert(labels.confirm, `${action}\n${labels.count}: ${remaining}`, [
      { text: common.cancel, style: 'cancel' },
      { text: common.confirmAction, onPress: apply },
    ]);
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color, fontWeight: '600' }}>{item.title} · {choices.length + 1} / {conflicts.length}</Text>
      <ComparisonTable color={color} headings={{ local: labels.current, server: labels.file }}
        rows={item.rows().map(({ file, ...row }) => ({ ...row, server: file }))} />
      {remaining > 1 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={{ flex: 1, color }}>{labels.all}</Text>
          <Switch disabled={disabled} accessibilityLabel={labels.all} value={all} onValueChange={setAll} />
        </View>
      )}
      <AppButton nativeGlass disabled={disabled} rightIcon="currentDevice" title={labels.keep} onPress={() => choose('current')} />
      <AppButton nativeGlass disabled={disabled} rightIcon="backupDocument" title={labels.useFile} onPress={() => choose('file')} />
    </View>
  );
}
