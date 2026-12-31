import { onDisplayUpload, planDisplay } from '@/services/profile-settings';
import { showAlert } from '@/components/show-alert';
import { flushMailLanguage } from '@/api/mail-language';
import { refreshAccount } from '@/api/account-profile';
import { syncGroupCache } from '@/services/group-snapshot-cache';
import { listPreferenceConflicts, resolvePreferenceConflict, syncBudgetPreferences } from '@/services/budget-preferences';
import { usePathname, useRouter } from 'expo-router';
import { getOffline, recheckNetwork, subscribeToNetwork } from '@/hooks/use-offline';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { ApiError } from '@/api/api-error';
import { useLanguage } from '@/hooks/use-language';
import { BudgetSessionBusyError, useBudgetAuth } from '@/components/budget-auth';
import { subscribeToBudgetMutations } from '@/database/budget-mutation';
import { BudgetDownloadRevision, BudgetSyncStatus, type BudgetSyncPhase } from '@/hooks/use-budget-download-revision';
import { EntryConflictChangedError, resolveEntrySyncConflict } from '@/repositories/entry-repository';
import { BudgetConflictChangedError, resolveBudgetEntityConflict } from '@/services/budget-entity-conflict';
import { clearSyncConflict, isConflictServerVersionCurrent, listSyncConflicts, syncConflictId, type SyncConflict } from '@/services/pending-sync-conflicts';
import { createBudgetUploadScheduler, createRefreshIndicator } from '@/services/budget-upload-scheduler';
import { downloadProfileBudgetChanges } from '@/services/initialize-profile-budget';
import { getBudgetUploadState, uploadBudgetChanges } from '@/services/upload-budget-changes';

const NO_CONFLICTS: SyncConflict[] = [];

export function AutomaticBudgetUpload({ children }: PropsWithChildren) {
  const database = useSQLiteContext();
  const router = useRouter();
  const pathname = usePathname();
  const { translations } = useLanguage();
  const syncMessages = useRef(translations.synchronization.refreshMessages);
  useEffect(() => { syncMessages.current = translations.synchronization.refreshMessages; }, [translations.synchronization.refreshMessages]);
  const notified = useRef(new Set<string>());
  const { user, databaseName, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = user?.userId;
  const wakeSync = useRef<(() => void) | null>(null);
  const refresh = useCallback(() => wakeSync.current?.(), []);
  const manualRefresh = useRef<(() => Promise<void>) | null>(null);
  const refreshFromServer = useCallback(async () => { await manualRefresh.current?.(); }, []);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [checkingNetwork, setCheckingNetwork] = useState(false);
  const [pending, setPending] = useState<{ userId: string; conflicts: SyncConflict[] } | null>(null);
  const resolveSelection = useRef<((conflict: SyncConflict, choice: 'local' | 'server') => Promise<void>) | null>(null);
  const resolveConflict = useCallback(async (conflict: SyncConflict, choice: 'local' | 'server') => {
    if (!resolveSelection.current) throw new Error('The conflict is no longer available');
    await resolveSelection.current(conflict, choice);
  }, []);
  const [downloadRevision, setDownloadRevision] = useState(0);
  const [status, setSyncStatus] = useState<{
    userId: string; phase: BudgetSyncPhase; checkedAt: number | null;
  }>();
  const syncStatus = { phase: 'waiting' as BudgetSyncPhase, checkedAt: null as number | null,
    ...(status && !needsSignIn && status.userId === userId ? { phase: status.phase, checkedAt: status.checkedAt } : {}) };

  useEffect(() => {
    if (!userId || needsSignIn) return;
    const conflictUserId = userId;
    let active = true;
    const batch = { limit: 100 };
    let foreground = AppState.currentState == null || AppState.currentState === 'active';
    let online = !getOffline();
    let checking = false;
    let manuallyRequested = false;
    const indicator = createRefreshIndicator(setManualRefreshing);
    function finishManualRefresh() {
      manuallyRequested = false;
      if (!checking) indicator.finish();
    }
    let resolving = false;
    let rejectedWithoutComparison = false;
    let stoppedPhase: BudgetSyncPhase | undefined;

    async function reloadConflicts() {
      const conflicts: SyncConflict[] = [...await listSyncConflicts(database), ...await listPreferenceConflicts(database)];
      if (active) setPending({ userId: conflictUserId, conflicts });
      return conflicts;
    }

    void reloadConflicts().catch(() => undefined);

    function showPhase(phase: BudgetSyncPhase) {
      if (!active) return;
      if (phase === 'legacy' || phase === 'failed') stoppedPhase = phase;
      setSyncStatus((previous) => ({
        userId: conflictUserId, phase,
        checkedAt: phase === 'synced' ? Date.now() : previous?.userId === conflictUserId ? previous.checkedAt : null,
      }));
    }

    let stage = 'outbox';
    const scheduler = createBudgetUploadScheduler(async () => {
      stage = 'outbox';
      const state = await getBudgetUploadState(database);
      function connected() {
        return active && foreground && online;
      }
      if (!connected() || resolving) return 'complete';
      if (state === 'blocked') {
        finishManualRefresh();
        showPhase('legacy');
        return 'blocked';
      }

      stage = 'session';
      return withBudgetSession(userId, async (headers) => {
        if (!connected() || resolving) return 'complete';
        void flushMailLanguage(userId, headers);
        if (state === 'ready') {
          stage = 'upload';
          showPhase('uploading');
          let conflictsChanged = false;
          const result = await uploadBudgetChanges(database, headers, connected, () => {
            if (active) setDownloadRevision((value) => value + 1);
          }, () => { conflictsChanged = true; }, batch);
          if (result === 'blocked') {
            finishManualRefresh();
            showPhase('failed');
          }
          if (result !== 'complete') {
            // Avoid scanning the entire remaining queue after each successful batch.
            if (conflictsChanged || result === 'blocked') await reloadConflicts();
            return result;
          }
        }
        if (!connected()) return 'complete';

        stage = 'download';
        showPhase('downloading');
        if (await downloadProfileBudgetChanges(database, headers) && active) {
          setDownloadRevision((value) => value + 1);
        }
        if (connected()) {
          stage = 'preferences';
          if (await syncBudgetPreferences(database, headers,
            databaseName ? remote => planDisplay(databaseName, remote) : undefined) && active) {
            setDownloadRevision((value) => value + 1);
          }
          try {
            if (await syncGroupCache(database, userId, headers) && active) {
              setDownloadRevision((value) => value + 1);
            }
          } catch {
            if (__DEV__) console.warn('[BudgetSync] Group cache refresh failed');
          }
          if (!connected()) return 'complete';
          void refreshAccount(userId).catch(() => undefined);
          stage = 'reconcile';
          const hasConflicts = (await reloadConflicts()).length > 0;
          const afterDownload = await getBudgetUploadState(database);
          finishManualRefresh();
          showPhase(hasConflicts ? 'conflict' : afterDownload === 'idle' ? 'synced' : 'pending');
          return !hasConflicts && afterDownload === 'ready' ? 'more' : 'complete';
        }
        return 'complete';
      });
    }, (error) => {
      const wasManual = manuallyRequested;
      finishManualRefresh();
      if (wasManual && online && active && (error instanceof TypeError
        || (error instanceof Error && error.message === 'Request timed out')
        || (error instanceof ApiError && error.status >= 500))) {
        showAlert(syncMessages.current.serverUnavailable);
      }
      if (!online) {
        showPhase('offline');
        return true;
      }
      if (error instanceof BudgetSessionBusyError) {
        if (wasManual) showPhase('retrying');
        return true;
      }
      void reloadConflicts().catch(() => undefined);
      if (error instanceof ApiError && error.status === 409) {
        rejectedWithoutComparison = true;
        if (__DEV__) console.warn(`[BudgetSync] ${stage}: HTTP 409`);
        showPhase('conflict');
        return false;
      }
      const retry = !(error instanceof ApiError)
        || error.status === 408 || error.status === 429 || error.status >= 500;
      if (__DEV__) {
        const cause = error instanceof ApiError ? `HTTP ${error.status}`
          : error instanceof Error ? 'Request failed' : typeof error;
        console.warn(`[BudgetSync] ${stage}: ${cause}`);
      }
      showPhase(retry ? 'retrying' : 'failed');
      return retry;
    });

    resolveSelection.current = async (conflict, choice) => {
      if (!active || resolving || !online || !foreground) {
        throw new Error('Connect to the server before resolving a conflict');
      }
      resolving = true;
      try {
        const id = syncConflictId(conflict);
        await withBudgetSession(conflictUserId, async (headers) => {
          if ('kind' in conflict) {
            await resolvePreferenceConflict(database, conflict, choice, headers);
            if (active) setDownloadRevision((value) => value + 1);
            return;
          }
          if (!await isConflictServerVersionCurrent(conflict, headers)) {
            await clearSyncConflict(database, id);
            return;
          }
          try {
            if ('entity' in conflict) await resolveBudgetEntityConflict(database, conflict, choice);
            else await resolveEntrySyncConflict(database, conflict, choice);
            if (active) setDownloadRevision((value) => value + 1);
          } catch (error) {
            if (!(error instanceof EntryConflictChangedError || error instanceof BudgetConflictChangedError)) throw error;
            // Keep the operation and let its next attempt refresh the comparison.
            await clearSyncConflict(database, id);
          }
        });
        await reloadConflicts();
        stoppedPhase = undefined;
        scheduler.resume();
        scheduler.wake();
      } finally {
        resolving = false;
      }
    };

    function updateNetwork() {
      const wasOnline = online;
      online = !getOffline();
      if (!online) {
        finishManualRefresh();
        showPhase('offline');
      } else if (stoppedPhase) {
        showPhase(stoppedPhase);
      } else if (!wasOnline) {
        showPhase('waiting');
      }
      scheduler.setAvailable(foreground && online);
    }

    const unsubscribeNetwork = subscribeToNetwork(updateNetwork);
    updateNetwork();

    const app = AppState.addEventListener('change', (state) => {
      foreground = state === 'active';
      scheduler.setAvailable(foreground && online);
    });

    manualRefresh.current = async () => {
      if (!active || checking || manuallyRequested || !indicator.begin()) return;
      checking = true;
      setCheckingNetwork(true);
      try {
        const offline = await recheckNetwork();
        if (!active) return;
        if (offline) {
          showPhase('offline');
          showAlert(syncMessages.current.noInternet);
          return;
        }
        manuallyRequested = true;
        // Keep the button disabled across the network check and session queue.
        showPhase('downloading');
        wakeSync.current?.();
      } catch {
        if (active) showAlert(syncMessages.current.serverUnavailable);
      } finally {
        checking = false;
        if (active) {
          setCheckingNetwork(false);
          if (!manuallyRequested) indicator.finish();
        }
      }
    };

    const unsubscribe = subscribeToBudgetMutations(database, scheduler.wake);
    const unsubscribeDisplay = onDisplayUpload(scheduler.wake);
    wakeSync.current = () => {
      if (rejectedWithoutComparison) {
        rejectedWithoutComparison = false;
        scheduler.resume();
      }
      scheduler.retryNow(manuallyRequested && (stage === 'session' || stage === 'outbox'));
    };

    return () => {
      active = false;
      indicator.dispose();
      scheduler.dispose();
      wakeSync.current = null;
      manualRefresh.current = null;
      setCheckingNetwork(false);
      resolveSelection.current = null;
      unsubscribe();
      app.remove();
      unsubscribeDisplay();
      unsubscribeNetwork();
    };
  }, [database, databaseName, needsSignIn, userId, withBudgetSession]);

  const conflicts = !needsSignIn && pending && pending.userId === userId ? pending.conflicts : NO_CONFLICTS;
  useEffect(() => {
    if (syncStatus.phase !== 'conflict' || !conflicts.length || pathname === '/settings/synchronization') return;
    const ids = conflicts.map(syncConflictId);
    if (ids.every((id) => notified.current.has(id))) return;
    for (const id of ids) notified.current.add(id);
    const text = translations.synchronization.page;
    showAlert(text.alertTitle, text.alertBody, [
      { text: text.later, style: 'cancel' },
      { text: text.resolve, onPress: () => router.push('/settings/synchronization') },
    ]);
  }, [conflicts, translations, pathname, router, syncStatus.phase]);

  return (
    <BudgetSyncStatus.Provider value={{
      ...syncStatus,
      refresh,
      refreshFromServer,
      checkingNetwork,
      manualRefreshing,
      conflicts,
      resolveConflict,
    }}>
      <BudgetDownloadRevision.Provider value={downloadRevision}>{children}</BudgetDownloadRevision.Provider>
    </BudgetSyncStatus.Provider>
  );
}
