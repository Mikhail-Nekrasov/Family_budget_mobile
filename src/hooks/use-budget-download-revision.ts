import { createContext, useContext, useEffect, useState } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { subscribeToBudgetMutations } from '@/database/budget-mutation';
import type { SyncConflict } from '@/services/pending-sync-conflicts';

export const BudgetDownloadRevision = createContext(0);

export function useBudgetDownloadRevision() {
  return useContext(BudgetDownloadRevision);
}

export function useBudgetDataRevision() {
  const database = useSQLiteContext();
  const downloadRevision = useBudgetDownloadRevision();
  const [localRevision, setLocalRevision] = useState(0);
  useEffect(() => subscribeToBudgetMutations(database, () => setLocalRevision((value) => value + 1)), [database]);
  return downloadRevision + localRevision;
}

export type BudgetSyncPhase =
  | 'waiting' | 'offline' | 'uploading' | 'downloading' | 'synced'
  | 'legacy' | 'pending' | 'conflict' | 'retrying' | 'failed';

export const BudgetSyncStatus = createContext<{
  phase: BudgetSyncPhase;
  checkedAt: number | null;
  refresh: () => void;
  refreshFromServer: () => Promise<void>;
  checkingNetwork: boolean;
  manualRefreshing: boolean;
  conflicts: SyncConflict[];
  resolveConflict: (conflict: SyncConflict, choice: 'local' | 'server') => Promise<void>;
}>({
  phase: 'waiting',
  checkedAt: null,
  refresh: () => undefined,
  refreshFromServer: async () => undefined,
  checkingNetwork: false,
  manualRefreshing: false,
  conflicts: [],
  resolveConflict: async () => undefined,
});

export function useBudgetSyncStatus() {
  return useContext(BudgetSyncStatus);
}
