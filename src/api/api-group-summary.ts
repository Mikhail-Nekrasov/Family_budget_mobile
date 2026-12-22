import { apiRequest } from '@/api/api-client';
import { groupMembers, type Group, type GroupMember, type SharedAccount } from '@/api/api-groups';
import type { EntryType } from '@/models/entry-type';
import type { Category } from '@/models/category';

export type GroupSource = { group: Group; showInPersonalBudget: boolean; selectedInSummary: boolean };
type RemoteAccount = { id: number; syncId: string; name: string; currencyCode: string; iconKey: string | null; color: string | null; balance: string | number; archivedAt: string | null };
type RemoteCategory = { id: number; syncId: string; name: string; type: EntryType; defaultKey: string | null; nameOverrides: Category['nameOverrides']; color: string | null; iconKey: string | null };
type EntryFields = { syncId: string; title: string; type: EntryType; amount: number | string; dateTime: string; description: string | null; createdByUserId?: number | null; createdByUsername?: string | null };
type RemoteEntry = EntryFields & { id: number; version: number; accountId: number; categoryId: number; categoryName: string };
type SharedEntry = EntryFields & { retainedEditable?: boolean; direction?: 'OUTGOING' | 'INCOMING'; categoryDefaultKey?: string | null; categorySyncId?: string; categoryName: string; categoryColor?: string; categoryIconKey?: string };
type SharedHistory = {
  account: SharedAccount;
  operations: { entityType: string; syncId: string; sourceVersion: number | null; deleted: boolean; data: SharedEntry | null }[];
};

type RemoteTransfer = {
  id?: number; syncId: string; version: number; fromAccountId: number; toAccountId: number;
  amount: number | string; targetAmount: number | string; dateTime: string;
  description: string | null; createdByUserId?: number | null; createdByUsername?: string | null;
};
type TransferLeg = {
  accountSyncId: string; name: string; currencyCode: string; amount: number | string;
  deleted: boolean; direction: 'OUTGOING' | 'INCOMING';
};
type CrossBudgetTransfer = {
  syncId: string; version: number; dateTime: string; description: string | null;
  deleted: boolean; createdByUserId: number | null; legs: TransferLeg[];
};

export type GroupSnapshot = {
  group?: Group;
  accounts: RemoteAccount[];
  categories: RemoteCategory[];
  entries: RemoteEntry[];
  shares: SharedHistory[];
  transfers?: RemoteTransfer[];
  crossBudgetTransfers?: CrossBudgetTransfer[];
  members?: GroupMember[];
};

export async function listGroupSources() {
  return await apiRequest('/api/groups/sync-memberships') as GroupSource[];
}

export async function getGroupSnapshot(id: number) {
  const [snapshot, members] = await Promise.all([
    apiRequest(`/api/groups/${id}/budget-snapshot`) as Promise<GroupSnapshot>,
    groupMembers(id).catch(() => undefined),
  ]);
  return { ...snapshot, members } satisfies GroupSnapshot;
}
