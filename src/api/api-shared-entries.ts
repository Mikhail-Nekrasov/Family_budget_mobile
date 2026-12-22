import { apiRequest } from '@/api/api-client';
import type { EntryType } from '@/models/entry-type';

export type ShareEntryScope = { groupId: number; shareId: number };
export type SharedCategoryChoice = {
  categoryId: number | null; syncId: string | null; defaultKey: string | null; name: string; type: EntryType; iconKey?: string | null; color?: string | null;
};

function endpoint({ groupId, shareId }: ShareEntryScope) {
  return `/api/groups/${groupId}/shared-accounts/${shareId}`;
}

export async function listSharedEntryCategories(scope: ShareEntryScope) {
  return await apiRequest(`${endpoint(scope)}/entry-categories`) as SharedCategoryChoice[];
}

export async function saveSharedEntry(scope: ShareEntryScope, entryId: string | undefined, command: string,
  input: { syncId: string; expectedVersion: number | null; title: string; type: EntryType; amount: string;
    dateTime: string; offsetMinutes?: number; description: string; categoryId: number | null; defaultKey: string | null },
  headers: Record<string, string>) {
  const path = entryId ? `/entries/${entryId}/commands/${command}` : `/entries/commands/${command}`;
  await apiRequest(endpoint(scope) + path, { method: entryId ? 'PUT' : 'POST', headers, body: JSON.stringify(input) });
}

export async function deleteSharedEntry(scope: ShareEntryScope, entryId: string, version: number, command: string, headers: Record<string, string>) {
  await apiRequest(`${endpoint(scope)}/entries/${entryId}/delete/commands/${command}`, {
    method: 'POST', headers, body: JSON.stringify({ expectedVersion: version }),
  });
}

function moveEndpoint(groupId: number, entryId: string) {
  return `/api/groups/${groupId}/cross-budget/entries/${entryId}`;
}

export async function listEntryMoveTargetOptions(groupId: number, entryId: string, dateTime: string, sourceGroupId?: number) {
  return await apiRequest(`${moveEndpoint(groupId, entryId)}/move-target-options?dateTime=${encodeURIComponent(dateTime)}${sourceGroupId ? `&sourceGroupId=${sourceGroupId}` : ''}`) as { accountSyncId: string; availableOnDate: boolean }[];
}

export async function moveSharedEntry(groupId: number, entryId: string, command: string, input: {
  expectedVersion: number; targetAccountId: number; categoryId: number | null; defaultKey: string | null;
  edit: { title: string; amount: string; dateTime: string; offsetMinutes: number; description: string };
}, headers: Record<string, string>, sourceGroupId?: number) {
  await apiRequest(`${moveEndpoint(groupId, entryId)}/move/commands/${command}${sourceGroupId ? `?sourceGroupId=${sourceGroupId}` : ''}`, {
    method: 'POST', headers, body: JSON.stringify(input),
  });
}

export async function savePersonalEntryWithSharing(
  command: string,
  mutation: {
    syncId: string; expectedVersion?: number; title: string; type: EntryType;
    amount: string; dateTime: string; description: string;
    accountSyncId: string; categorySyncId: string;
  },
  occurredAt: string,
  headers: Record<string, string>,
) {
  await apiRequest(`/api/sync/timed/entries/${command}`, {
    method: mutation.expectedVersion == null ? 'POST' : 'PUT', headers,
    body: JSON.stringify({ mutation, eventTime: mutation.expectedVersion == null
      ? { createdAt: occurredAt, occurredAt } : { occurredAt } }),
  });
}

export async function deletePersonalEntryWithSharing(
  command: string,
  syncId: string,
  expectedVersion: number,
  occurredAt: string,
  headers: Record<string, string>,
) {
  await apiRequest(`/api/sync/timed/entries/${command}/delete`, {
    method: 'POST', headers, body: JSON.stringify({ mutation: { syncId, expectedVersion }, eventTime: { occurredAt } }),
  });
}

export async function saveGroupOwnedEntry(groupId: number, entryId: number, command: string, input: {
  expectedVersion: number; title: string; type: EntryType; amount: string; dateTime: string;
  description: string; accountId: number; categoryId: number;
}, headers: Record<string, string>) {
  await apiRequest(`/api/groups/${groupId}/entries/${entryId}/commands/${command}`, {
    method: 'PUT', headers, body: JSON.stringify(input),
  });
}

export async function deleteGroupOwnedEntry(groupId: number, entryId: number, command: string,
  expectedVersion: number, headers: Record<string, string>) {
  await apiRequest(`/api/groups/${groupId}/entries/${entryId}/delete/commands/${command}`, {
    method: 'POST', headers, body: JSON.stringify({ expectedVersion }),
  });
}
