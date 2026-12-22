import type { SQLiteDatabase } from 'expo-sqlite';

import type { Group, GroupMember, SharedAccount } from '@/api/api-groups';

export type MemberDetails = { group: Group; actor: GroupMember; member: GroupMember; shares: SharedAccount[] };

const previews = new WeakMap<SQLiteDatabase, MemberDetails>();

export function rememberMemberPreview(database: SQLiteDatabase, details: MemberDetails) {
  previews.set(database, details);
}

export function readMemberPreview(database: SQLiteDatabase, userId: string, groupId: number, memberId: number) {
  const preview = previews.get(database);
  if (preview?.group.id === groupId && preview.member.userId === memberId && String(preview.actor.userId) === userId) {
    return preview;
  }
}

export function clearMemberPreview(database: SQLiteDatabase, userId: string, groupId: number, memberId: number) {
  if (readMemberPreview(database, userId, groupId, memberId)) previews.delete(database);
}
