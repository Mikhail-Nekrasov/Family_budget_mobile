import type { EntryType } from '@/models/entry-type';

export type Entry = {
  syncId: string;
  serverId: number | null;
  serverVersion: number | null;
  title: string;
  retained?: import('./retained').Retained & {
    originalAccount: import('./account').Account; originalCategory: import('./category').Category;
  };
  sharedScope?: { groupId: number; shareId?: number; groupEntryId?: number; groupCategoryId?: number; accountId?: number; categoryDefaultKey?: string | null };
  createdByUserId?: number | null;
  createdByUsername?: string | null;
  type: EntryType;
  amountMinor: number;
  dateTime: string;
  description: string | null;
  accountSyncId: string;
  categorySyncId: string;
};