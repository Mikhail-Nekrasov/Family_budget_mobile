import type { Group, GroupMember, LinkPreview } from '@/api/api-groups';

type SnapshotRow = {
  source: { group: Group; showInPersonalBudget: boolean };
  snapshot?: { members?: GroupMember[] };
};

export function cachedDirectory(rows: SnapshotRow[]) {
  return rows.map(({ source, snapshot }) => ({
    ...source.group, members: snapshot?.members ?? [],
  }));
}

// Retain only the most recent preview in this signed-in session. Never store a link or token.
export function createPreviewCache() {
  let last: { key: string; value: LinkPreview; until: number } | undefined;
  return {
    read(key: string, now: number) {
      return last && last.key === key && now < last.until ? last.value : undefined;
    },
    save(key: string, value: LinkPreview, now: number) {
      last = { key, value: value.invitedByPhoto ? { ...value, invitedByPhoto: undefined } : value, until: Math.min(value.expires, now + 60_000) };
    },
    clear() { last = undefined; },
  };
}

export const PREVIEW_DELAY_MS = 300;
