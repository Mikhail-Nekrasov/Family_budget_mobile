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
    dateTime: string; description: string; categoryId: number | null; defaultKey: string | null },
  headers: Record<string, string>) {
  const path = entryId ? `/entries/${entryId}/commands/${command}` : `/entries/commands/${command}`;
  await apiRequest(endpoint(scope) + path, { method: entryId ? 'PUT' : 'POST', headers, body: JSON.stringify(input) });
}

export async function deleteSharedEntry(scope: ShareEntryScope, entryId: string, version: number, command: string, headers: Record<string, string>) {
  await apiRequest(`${endpoint(scope)}/entries/${entryId}/delete/commands/${command}`, {
    method: 'POST', headers, body: JSON.stringify({ expectedVersion: version }),
  });
}
