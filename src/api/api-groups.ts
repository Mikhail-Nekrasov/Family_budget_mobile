import { apiRequest } from '@/api/api-client';

export type Group = { id: number; ownerId: number; name: string; createdAt?: string; description?: string; iconKey?: string; iconColor?: string | null; mode: 'ACTIVE' | 'ARCHIVED' | 'READ_ONLY' };
export type GroupMember = { userId: number; username: string; role: 'OWNER' | 'ADMIN' | 'MEMBER'; owner: boolean; joinedAt?: string };
export type GroupInvitation = { id: number; groupId: number; groupName: string; invitedByUsername: string; invitedByAvatarIndex?: number; iconKey?: string; iconColor?: string | null; groupDescription?: string; memberCount?: number };
export type SharedAccount = {
  display?: import('@/services/shared-account-display').SharedAccountDisplay | null;
  id: number; version: number; accountId: number | null; accountSyncId: string;
  ownerId: number; ownerUsername: string; name: string; currencyCode: string; iconKey: string | null; color?: string | null;
  active: boolean; accessGranted?: boolean; showBalance?: boolean; balanceVisible: boolean; balance: number | string | null;
  revealedAllInCurrentPeriod: boolean; previouslyRevealedAll: boolean;
};

type Headers = Record<string, string>;

export async function listGroups() {
  return await apiRequest('/api/groups') as Group[];
}

export async function getGroup(id: number) {
  return await apiRequest(`/api/groups/${id}`) as Group;
}

export async function groupMembers(id: number) {
  return await apiRequest(`/api/groups/${id}/members`) as GroupMember[];
}

export async function sharedAccounts(id: number) {
  return await apiRequest(`/api/groups/${id}/shared-accounts`) as SharedAccount[];
}

export async function listGroupInvitations() {
  return await apiRequest('/api/group-invitations') as GroupInvitation[];
}

type NewGroup = {
  name: string;
  description: string;
  iconKey: string;
  iconColor: string | null;
  showInPersonalBudget: boolean;
};

export async function createGroup(group: NewGroup, headers: Headers) {
  return await apiRequest('/api/groups', { method: 'POST', body: JSON.stringify(group), headers }) as Group;
}

export async function inviteGroupMember(id: number, username: string, headers: Headers) {
  await apiRequest(`/api/groups/${id}/invitations`, { method: 'POST', body: JSON.stringify({ username }), headers });
}

export async function answerGroupInvitation(id: number, answer: 'accept' | 'decline', headers: Headers) {
  return await apiRequest(`/api/group-invitations/${id}/${answer}`, { method: 'POST', headers }) as Group | null;
}

export type GroupOrder = { active: number[]; archived: number[] };

export async function getGroupOrder() {
  return await apiRequest('/api/groups/order') as GroupOrder;
}

export async function saveGroupOrder(archived: boolean, groupIds: number[], headers: Headers) {
  return await apiRequest('/api/groups/order', {
    method: 'PUT',
    body: JSON.stringify({ archived, groupIds }),
    headers,
  }) as GroupOrder;
}

export async function deleteGroup(id: number, headers: Headers) {
  await apiRequest(`/api/groups/${id}`, { method: 'DELETE', headers });
}

export async function getGroupPreference(id: number) {
  return await apiRequest(`/api/groups/${id}/display-preference`) as { showInPersonalBudget: boolean; selectedInSummary: boolean };
}

export async function updateGroup(id: number, group: Omit<NewGroup, "showInPersonalBudget">, headers: Headers) {
  return await apiRequest(`/api/groups/${id}`, { method: 'PUT', body: JSON.stringify(group), headers }) as Group;
}

export async function archiveGroup(id: number, archived: boolean, headers: Headers) {
  return await apiRequest(`/api/groups/${id}/archive`, { method: 'PUT', body: JSON.stringify({ archived }), headers }) as Group;
}

export async function saveGroupPreference(id: number, showInPersonalBudget: boolean, headers: Headers) {
  await apiRequest(`/api/groups/${id}/display-preference`, {
    method: 'PUT', body: JSON.stringify({ showInPersonalBudget }), headers,
  });
}

export async function leaveGroup(id: number, headers: Headers) {
  await apiRequest(`/api/groups/${id}/leave`, { method: 'POST', headers });
}

export async function removeGroupMember(id: number, memberId: number, headers: Headers) {
  await apiRequest(`/api/groups/${id}/members/${memberId}`, { method: 'DELETE', headers });
}

export type OperationPermissions = { userId: number; ownOperations: boolean; otherOperations: boolean };

export async function listOwnedGroupAccounts(id: number) {
  return await apiRequest(`/api/groups/${id}/owned-accounts`) as { id: number; name: string; archivedAt: string | null }[];
}

export async function getOperationPermissions(id: number, accountId: number) {
  return await apiRequest(`/api/groups/${id}/accounts/${accountId}/operation-permissions`) as OperationPermissions[];
}

export async function setOperationPermissions(id: number, accountId: number, permissions: OperationPermissions, headers: Headers) {
  const { userId, ownOperations, otherOperations } = permissions;
  return await apiRequest(`/api/groups/${id}/accounts/${accountId}/operation-permissions/${userId}`, {
    method: 'PUT', body: JSON.stringify({ ownOperations, otherOperations }), headers,
  }) as OperationPermissions;
}

export async function openPersonalShare(groupId: number, accountId: number, commandId: string,
  expectedVersion: number | null, revealAllHistory: boolean, showBalance: boolean, headers: Headers) {
  return await apiRequest(`/api/groups/${groupId}/shared-accounts/source-accounts/${accountId}/commands/${commandId}`, {
    method: 'POST',
    body: JSON.stringify({ expectedVersion, revealAllHistory, confirmDisclosure: revealAllHistory, showBalance }),
    headers,
  }) as SharedAccount;
}

export async function closePersonalShare(groupId: number, shareId: number, commandId: string, headers: Headers) {
  return await apiRequest(`/api/groups/${groupId}/shared-accounts/${shareId}/close/commands/${commandId}`, {
    method: 'POST', headers,
  }) as SharedAccount;
}

export async function getMyOperationPermissions(groupId: number, accountId: number) {
  return await apiRequest(`/api/groups/${groupId}/accounts/${accountId}/operation-permissions/me`) as OperationPermissions;
}

export async function saveSharedBalanceVisibility(groupId: number, shareId: number, visible: boolean, headers: Headers) {
  return await apiRequest(`/api/groups/${groupId}/shared-accounts/${shareId}/balance-visibility`, {
    method: 'PUT', headers, body: JSON.stringify({ visible }),
  }) as SharedAccount;
}

export async function saveGroupSummarySelection(id: number, selectedInSummary: boolean, headers: Headers) {
  await apiRequest(`/api/groups/${id}/display-preference`, {
    method: 'PUT', body: JSON.stringify({ selectedInSummary }), headers,
  });
}

export type OwnershipCandidate = { userId: number; username: string; eligible: boolean };

export async function getGroupExitOptions(groupId: number) {
  return await apiRequest(`/api/groups/${groupId}/exit-options`) as {
    candidates: OwnershipCandidate[]; canDelete: boolean;
  };
}

export async function listOwnershipCandidates(groupId: number) {
  return await apiRequest(`/api/groups/${groupId}/ownership-candidates`) as OwnershipCandidate[];
}

export async function assignOwnerAndLeave(groupId: number, userId: number, headers: Headers) {
  await apiRequest(`/api/groups/${groupId}/assign-owner-and-leave`, {
    method: 'POST', headers, body: JSON.stringify({ userId }),
  });
}

export async function getGroupSubscriptionAccess() {
  return await apiRequest('/api/subscriptions/group-access') as { canCreateGroups: boolean };
}

export async function updateSharedAccountDisplay(groupId: number, shareId: number, hidden: boolean, archived: boolean,
  headers: Headers, importLocal = false) {
  return await apiRequest(`/api/groups/${groupId}/shared-accounts/${shareId}/viewer-display`, {
    method: 'PUT', body: JSON.stringify({ hidden, archived, importLocal }), headers,
  }) as import('@/services/shared-account-display').SharedAccountDisplay;
}

type InvitationDetails = { invitedByAvatarIndex?: number; invitedBy: string; iconKey: string; iconColor: string | null; expires: number };
export type InviteLink = InvitationDetails & { id: number; groupName: string; username: string | null; applicant: number | null };
export type LinkPreview = InvitationDetails & { invitedByPhoto?: string | null; groupId: number; name: string; member: boolean };
export type OwnedLink = { groupId: number; link: InviteLink };
export type GroupInbox = { invitations: GroupInvitation[]; links: OwnedLink[] };

export async function getGroupInbox() {
  return await apiRequest('/api/groups/invite-links/inbox') as GroupInbox;
}

export async function getGroupDirectory() {
  const rows = await apiRequest('/api/groups/directory') as { group: Group; members: GroupMember[] }[];
  return rows.map(({ group, members }) => ({ ...group, members }));
}

export async function listInviteLinks(id: number) {
  return await apiRequest(`/api/groups/${id}/invite-links`) as InviteLink[];
}
export async function createInviteLink(id: number, headers: Headers) {
  return await apiRequest(`/api/groups/${id}/invite-links`, { method: 'POST', headers }) as { url: string; expires: number };
}
export async function decideInviteLink(id: number, link: InviteLink, approve: boolean, headers: Headers) {
  await apiRequest(`/api/groups/${id}/invite-links/${link.id}`, {
    method: 'POST', headers, body: JSON.stringify({ applicant: link.applicant, approve }),
  });
}
export async function openInviteLink(token: string, action: 'preview' | 'join', headers: Headers) {
  return await apiRequest('/api/groups/invite-links/' + action, {
    method: 'POST', headers, body: JSON.stringify({ token }),
  }) as LinkPreview;
}
