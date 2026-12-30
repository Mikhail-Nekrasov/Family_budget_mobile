import type { SQLiteDatabase } from 'expo-sqlite';

import { apiRequest } from '@/api/api-client';
import { ApiError } from '@/api/api-error';
import { sendWithDependencyRecovery } from '@/services/restore-sync-dependency';
import { BudgetEntityConflictError, mergeBudgetEntityVersions, readBudgetEntityConflict, resolveBudgetEntityConflict } from '@/services/budget-entity-conflict';
import { getAccountBySyncId } from '@/repositories/account-repository';
import { getCategoryBySyncId } from '@/repositories/category-repository';
import { getEntryBySyncId, resolveEntrySyncConflict } from '@/repositories/entry-repository';
import { EntrySyncConflictError, mergeEntryVersions, readEntrySyncConflict } from '@/services/entry-sync-conflict';
import { readSyncCommandResponse } from '@/api/sync-command-request';
import {
  acknowledgeSyncCommand,
  claimNextSyncCommand,
  claimSyncBatch,
  type ClaimedSyncCommand,
  getPendingSyncCommands,
} from '@/repositories/sync-outbox-repository';

import { listSyncConflicts, parkSyncConflict, versionsAgree } from '@/services/pending-sync-conflicts';

import type { BudgetUploadResult } from '@/services/budget-upload-scheduler';

const BATCH_SIZE = 10;

export async function getBudgetUploadState(database: SQLiteDatabase): Promise<'blocked' | 'idle' | 'ready'> {
  const state = await database.getFirstAsync<{ canUpload: number; hasCommands: number }>(`
    SELECT (initial_sync_complete = 1 AND download_cursor IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM sync_outbox queued
          LEFT JOIN categories c ON c.sync_id = queued.entity_sync_id
          WHERE queued.entity_type = 'CATEGORY' AND queued.operation = 'CREATE'
            AND (c.default_key IS NOT NULL OR json_extract(queued.payload_json, '$.defaultKey') IS NOT NULL)
        )) AS canUpload,
      EXISTS (SELECT 1 FROM sync_outbox) AS hasCommands
    FROM sync_state WHERE id = 1
  `);
  if (!state?.canUpload) return 'blocked';
  return state.hasCommands ? 'ready' : 'idle';
}

function wireCommand({ commandId, request }: ClaimedSyncCommand) {
  const parts = request.path.slice('/api/sync/'.length).split('/');
  const index = parts.indexOf(commandId);
  if (!request.path.startsWith('/api/sync/') || index < 1) throw new Error('Invalid sync path');
  parts.splice(index, 1);
  return { commandId, action: request.method + ' ' + parts.join('/'), body: request.body };
}

async function submitBatch(
  database: SQLiteDatabase, headers: Record<string, string>, commands: ClaimedSyncCommand[],
  policy: { limit: number }, shouldContinue: () => boolean,
) {
  let results: unknown;
  try {
    results = await apiRequest('/api/sync/batch', {
      method: 'POST', headers, body: JSON.stringify({ commands: commands.map(wireCommand) }),
    });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 0;
    if ([404, 405, 501].includes(status)) {
      policy.limit = 1;
      return commands.slice(0, BATCH_SIZE);
    }
    if ([408, 413, 504].includes(status) || (error instanceof Error && error.message === 'Request timed out')) {
      policy.limit = Math.max(1, Math.floor(commands.length / 2));
      if (status === 413) return [];
    }
    throw error;
  }

  // Validate the entire reply before removing even one durable command.
  if (!Array.isArray(results) || results.length !== commands.length) throw new Error('Incomplete sync batch');
  const receipts = results.map((item, index) => {
    const command = commands[index];
    if (item?.commandId !== command.commandId || !Number.isInteger(item.status)
        || item.status < 200 || item.status > 599) throw new Error('Invalid sync batch result');
    return item.status < 300 ? readSyncCommandResponse(command, JSON.parse(item.body)) : null;
  });
  const retry: ClaimedSyncCommand[] = [];
  for (const [index, command] of commands.entries()) {
    if (!shouldContinue()) break;
    const receipt = receipts[index];
    if (receipt) await acknowledgeSyncCommand(database, command.commandId, receipt);
    else retry.push(command); // Use the original error payload and conflict handling via single replay.
  }
  return retry;
}

/** Run one batch within the profile's authenticated session. */
export async function uploadBudgetChanges(
  database: SQLiteDatabase,
  headers: Record<string, string>,
  shouldContinue: () => boolean,
  onRestoredLocalEntity?: () => void,
  onConflictParked?: () => void,
  batch?: { limit: number },
): Promise<BudgetUploadResult> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  let ready: ClaimedSyncCommand[] = [];
  if (batch && batch.limit > 1 && shouldContinue()) {
    ready = await claimSyncBatch(database, batch.limit, timeZone);
    if (!shouldContinue()) return 'complete';
    if (ready.length > 1) {
      ready = await submitBatch(database, headers, ready, batch, shouldContinue);
      if (!shouldContinue()) return 'complete';
      if (!ready.length) return (await getPendingSyncCommands(database, 1)).length ? 'more' : 'complete';
    }
  }

  for (let sent = 0; sent < (ready.length || BATCH_SIZE); sent++) {
    if (!shouldContinue()) return 'complete';
    const command = ready[sent] ?? await claimNextSyncCommand(database, timeZone);
    if (!command) {
      return (await getPendingSyncCommands(database, 1)).length && !(await listSyncConflicts(database)).length
        ? 'blocked' : 'complete';
    }

    if (!shouldContinue()) return 'complete';
    try {
      const data = await (async () => {
        const { path, method, body } = command.request;
        try {
          return await sendWithDependencyRecovery(database, path, method, headers, body, shouldContinue);
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409
              || error.message !== 'Shared accounts require the online API; queued personal commands are not allowed'
              || !/^\/api\/sync\/(entries|transfers)\//.test(path)
              || !shouldContinue()) throw error;

          const creation = command.operation === 'CREATE';
          const origin = creation ? JSON.parse(command.payloadJson).creationEventTime : null;
          if (!Number.isFinite(Date.parse(command.createdAt))
              || (creation && (typeof origin !== 'string' || !Number.isFinite(Date.parse(origin))))) throw error;
          const occurredAt = creation ? origin : command.createdAt;
          const eventTime = JSON.stringify({ createdAt: origin, occurredAt });
          // The server explicitly rejected the original command before storing a receipt.
          // Preserve the original mutation bytes and persist the replacement before sending it.
          const replacement = {
            path: path.replace('/api/sync/', '/api/sync/timed/'),
            method,
            body: `{"mutation":${body},"eventTime":${eventTime}}`,
          };
          const result = await database.runAsync(
            'UPDATE sync_outbox SET request_json = ? WHERE command_id = ? AND request_json = ?',
            JSON.stringify(replacement), command.commandId, JSON.stringify(command.request),
          );
          if (result.changes !== 1 || !shouldContinue()) return null;
          return sendWithDependencyRecovery(database, replacement.path, method, headers, replacement.body, shouldContinue);
        }
      })().catch(async (error: unknown) => {
        const conflict = readEntrySyncConflict(error, command);
        if (!conflict) {
          const entityConflict = await readBudgetEntityConflict(database, headers, command, error);
          if (entityConflict) throw new BudgetEntityConflictError(entityConflict);
          throw error;
        }
        // The queued version is already usable. Local reads only enrich the comparison.
        try {
          const current = await getEntryBySyncId(database, conflict.syncId);
          if (current) {
            conflict.local = {
              title: current.title, type: current.type, amountMinor: current.amountMinor,
              dateTime: current.dateTime.slice(0, 19), description: current.description || null,
              accountSyncId: current.accountSyncId, categorySyncId: current.categorySyncId,
            };
          } else {
            const deletion = await database.getFirstAsync(
              "SELECT 1 FROM sync_outbox WHERE entity_type = 'ENTRY' AND entity_sync_id = ? AND operation = 'DELETE'",
              conflict.syncId,
            );
            conflict.localDeleted = Boolean(deletion);
          }
          const [account, category] = await Promise.all([
            getAccountBySyncId(database, conflict.local.accountSyncId),
            getCategoryBySyncId(database, conflict.local.categorySyncId),
          ]);
          conflict.local.currencyCode = account?.currencyCode;
          conflict.local.accountName = account?.name;
          conflict.local.categoryName = category?.name;
        } catch {
          // Preserve the conflict even if SQLite could not read display metadata.
        }
        throw new EntrySyncConflictError(conflict);
      });
      if (data === null) return 'complete';
      const acknowledgement = readSyncCommandResponse(command, data);
      await acknowledgeSyncCommand(database, command.commandId, acknowledgement);
    } catch (error) {
      if (!(error instanceof EntrySyncConflictError || error instanceof BudgetEntityConflictError)) throw error;
      // A local deletion loses to a confirmed server edit. Keep the rejected
      // command available if the local snapshot cannot be restored.
      try {
        if (error instanceof EntrySyncConflictError && ((error.conflict.localDeleted && error.conflict.server)
            || versionsAgree(error.conflict) || mergeEntryVersions(error.conflict, 'server')?.disputed === false)) {
          await resolveEntrySyncConflict(database, error.conflict, 'server');
          onRestoredLocalEntity?.();
          continue;
        }
        if (error instanceof BudgetEntityConflictError && (
            mergeBudgetEntityVersions(error.conflict, 'server')?.disputed === false)) {
          await resolveBudgetEntityConflict(database, error.conflict, 'server', true);
          onRestoredLocalEntity?.();
          continue;
        }
        if (error instanceof BudgetEntityConflictError && (versionsAgree(error.conflict)
            || (command.operation === 'DELETE' && error.conflict.server && !error.conflict.local))) {
          await resolveBudgetEntityConflict(database, error.conflict, 'server');
          onRestoredLocalEntity?.();
          continue;
        }
      } catch {
        // Preserve the full conflict for an explicit decision.
      }
      await parkSyncConflict(database, command.commandId, error.conflict);
      onConflictParked?.();
    }
  }

  return (await getPendingSyncCommands(database, 1)).length ? 'more' : 'complete';
}
