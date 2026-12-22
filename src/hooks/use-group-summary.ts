import { useOffline } from '@/hooks/use-offline';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import type { GroupSnapshot } from '@/api/api-group-summary';
import { useBudgetAuth } from '@/components/budget-auth';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { useBudgetDataRevision } from '@/hooks/use-budget-download-revision';
import { readGroupCache } from '@/services/group-snapshot-cache';
import type { SummarySelection } from '@/services/summary-selection';

export function personalSummaryKey(userId: string) {
  return `group-summary.personal.${userId}`;
}

const EMPTY: GroupSnapshot[] = [];

export function useGroupSummary(selection?: SummarySelection, personalOnlyOffline = false) {
  const { user, needsSignIn } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const { invitations } = useGroupDirectory();
  const database = useSQLiteContext();
  const revision = useBudgetDataRevision();
  const key = JSON.stringify([userId, selection]);
  const [result, setResult] = useState<{
    key: string; snapshots: GroupSnapshot[]; includesPersonal: boolean; hasSelectedGroups: boolean;
    hasAvailableGroups: boolean; eligible: boolean; failed: boolean;
  }>();

  useEffect(() => {
    if (!userId) return;
    let active = true;
    async function load(id: string) {
      const currentSelection = JSON.parse(key)[1] as SummarySelection | null;
      let includesPersonal = currentSelection?.includesPersonal ?? true;
      try {
        if (!currentSelection) includesPersonal = await AsyncStorage.getItem(personalSummaryKey(id)) !== 'off';
        const cached = await readGroupCache(database);
        const available = cached?.groups.filter(({ source }) => source.group.mode !== 'ARCHIVED' && source.showInPersonalBudget) ?? [];
        const selected = available.filter(({ source }) => currentSelection
          ? currentSelection.groupIds.includes(source.group.id) : source.selectedInSummary);
        if (active) setResult({
          key, includesPersonal: includesPersonal || !selected.length, hasAvailableGroups: available.length > 0, hasSelectedGroups: selected.length > 0,
          snapshots: selected.flatMap(({ snapshot }) => snapshot ? [snapshot] : []),
          eligible: cached?.eligible ?? true, failed: false,
        });
      } catch {
        if (active) setResult({ key, includesPersonal, snapshots: EMPTY, hasAvailableGroups: false,
          hasSelectedGroups: false, eligible: true, failed: true });
      }
    }
    void load(userId);
    return () => { active = false; };
  }, [database, key, revision, userId]);

  const offline = useOffline() && personalOnlyOffline;
  const current = result?.key === key ? result : undefined;
  return {
    hasSelectedGroups: !offline && (current?.hasSelectedGroups ?? false),
    hasAvailableGroups: current?.hasAvailableGroups ?? false,
    hideSourcesButton: current?.eligible === false && invitations.length === 0,
    snapshots: offline ? EMPTY : current?.snapshots ?? EMPTY,
    includesPersonal: offline || (current?.includesPersonal ?? selection?.includesPersonal ?? true),
    loading: !offline && Boolean(userId && !current),
    failed: !offline && (current?.failed ?? Boolean(selection !== undefined && !userId)),
  };
}
