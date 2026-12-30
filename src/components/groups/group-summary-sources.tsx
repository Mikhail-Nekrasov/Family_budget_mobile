import { InfoMessage } from '@/components/info-message';
import { usePendingSave } from '@/hooks/use-pending-save';
import { useOffline } from '@/hooks/use-offline';
import { publishBudgetMutation } from '@/database/budget-mutation';
import type { SummarySelection } from '@/services/summary-selection';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { useBudgetDownloadRevision } from '@/hooks/use-budget-download-revision';
import { previewGroupSummarySelection, readGroupCache, writeGroupSummaryPreference } from '@/services/group-snapshot-cache';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { GroupSource } from '@/api/api-group-summary';
import { saveGroupSummarySelection } from '@/api/api-groups';
import { useBudgetAuth } from '@/components/budget-auth';
import { AppButton } from '@/components/app-button';
import { FormHeader } from '@/components/form-header';
import { formStyles } from '@/components/form-styles';
import { iconForeground } from '@/constants/icon-colors';
import { GroupIcon, groupCardLayout, Initials } from '@/components/groups/group-card';
import { ActionIcon } from '@/components/icons/action-icon';
import { ScreenBackground } from '@/components/screen-background';
import { personalSummaryKey } from '@/hooks/use-group-summary';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export function GroupSummarySources({ onClose, selection, onApply }: {
  onClose: () => void; selection?: SummarySelection;
  onApply?: (selection: SummarySelection) => void;
}) {
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const database = useSQLiteContext();
  const revision = useBudgetDownloadRevision();
  const offline = useOffline();
  const { translations } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const [baseline, setBaseline] = useState<GroupSource[]>();
  const [initialPersonal, setInitialPersonal] = useState(true);
  const [groups, setGroups] = useState<GroupSource[]>([]);
  const [personal, setPersonal] = useState(true);
  const [error, setError] = useState(false);
  const [edited, setEdited] = useState(false);
  const operation = usePendingSave(`sources:${userId}`);
  const busy = operation.busy;

  useEffect(() => {
    if (!userId || edited) return;
    let active = true;
    async function load(id: string) {
      try {
        const personal = selection?.includesPersonal ?? (await AsyncStorage.getItem(personalSummaryKey(id)) !== 'off');
        if (active) {
          setPersonal(personal);
          setInitialPersonal(personal);
        }
        const cache = await readGroupCache(database);
        const sources = cache?.groups.map(({ source }) => source).filter((item) => item.group.mode !== 'ARCHIVED' && item.showInPersonalBudget) ?? [];
        const rows = selection ? sources.map((item) => ({
          ...item, selectedInSummary: selection.groupIds.includes(item.group.id),
        })) : sources;
        if (active) {
          setGroups(rows);
          setBaseline(rows);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      }
    }
    void load(userId);
    return () => { active = false; };
  }, [userId, database, revision, selection, edited]);

  function toggle(item?: GroupSource) {
    if (offline || !baseline || busy) return;
    setEdited(true);
    if (!item) setPersonal((value) => !value);
    else setGroups((current) => current.map((source) => source.group.id === item.group.id
      ? { ...source, selectedInSummary: !source.selectedInSummary } : source));
  }

  async function save() {
    if (!userId || !baseline || busy || offline) return;
    if (onApply) {
      onApply({ includesPersonal: personal, groupIds: groups.filter((item) => item.selectedInSummary).map(({ group }) => group.id) });
      onClose();
      return;
    }
    const task = operation.begin();
    if (!task) return;
    setError(false);
    const changed = groups.filter((item) => item.selectedInSummary !==
      baseline.find(({ group }) => group.id === item.group.id)?.selectedInSummary);
    let finishPreview: (() => void) | undefined;
    try {
      if (changed.length) {
        finishPreview = previewGroupSummarySelection(database, new Map(
          changed.map(({ group, selectedInSummary }) => [group.id, selectedInSummary]),
        ));
      }
      if (personal !== initialPersonal) {
        await AsyncStorage.setItem(personalSummaryKey(userId), personal ? 'on' : 'off');
        publishBudgetMutation(database);
      }
      if (changed.length) {
        await withBudgetSession(userId, async (headers) => {
          for (const { group, selectedInSummary } of changed) {
            await saveGroupSummarySelection(group.id, selectedInSummary, headers);
            await writeGroupSummaryPreference(database, group.id, 'selectedInSummary', selectedInSummary);
          }
        });
      }
      if (task.visible()) onClose();
    } catch {
      if (task.visible()) setError(true);
    } finally {
      finishPreview?.();
      task.finish();
    }
  }

  function row(name: string, checked: boolean, source?: GroupSource) {
    const background = source?.group.iconColor;
    return (
      <Pressable key={source?.group.id ?? 'personal'} accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: offline || busy || !baseline }} disabled={offline || busy || !baseline}
        style={[groupCardLayout, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
        onPress={() => toggle(source)}>
        {source ? (
          <View style={{ width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
            backgroundColor: background ?? colors.background }}>
            <GroupIcon iconKey={source.group.iconKey} color={background ? iconForeground(background) : colors.accent} />
          </View>
        ) : <Initials userId={user?.userId} name={user?.username ?? name} size={40} />}
        <Text style={{ flex: 1, color: colors.textPrimary, fontSize: 16 }}>{name}</Text>
        <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 1,
          borderColor: checked ? colors.accent : colors.border, alignItems: 'center', justifyContent: 'center' }}>
          {checked && <ActionIcon name="check" color={colors.accent} size={18} />}
        </View>
      </Pressable>
    );
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
        <FormHeader title={labels.summarySources} onBack={onClose} disabled={false} />
        <ScrollView contentContainerStyle={{ padding: 20, gap: 4 }} showsVerticalScrollIndicator={false}>
          {row(labels.personalAccounts, personal)}
          {groups.map((item) => row(item.group.name, item.selectedInSummary, item))}
          {error && <InfoMessage tone={offline ? 'info' : 'error'}>{labels.summaryUnavailable}</InfoMessage>}
        </ScrollView>
        <View style={formStyles.actions}>
          <AppButton title={translations.common.save} nativeGlass variant="primary" rightIcon="check"
            disabled={!baseline || busy || offline} loading={busy} onPress={() => { void save(); }} />
          <AppButton title={translations.common.cancel} nativeGlass rightIcon="cancel" disabled={busy} onPress={onClose} />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}
