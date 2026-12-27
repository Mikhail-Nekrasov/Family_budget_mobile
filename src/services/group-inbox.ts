import type { GroupInbox, OwnedLink } from '@/api/api-groups';

export function liveLinks(links: OwnedLink[], now: number) {
  return links.filter(row => row.link.expires > now);
}

export function summarizeInbox({ links, invitations }: GroupInbox) {
  const requests = links.filter(row => row.link.applicant != null);
  return { requests, inboxCount: invitations.length + requests.length };
}
