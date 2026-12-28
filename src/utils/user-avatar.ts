// Stable order shared with GroupInvitationResponse.avatarIndex.
export const AVATAR_COLORS = [
  '#910131', '#A93151', '#D50145',
  '#095D01', '#017901', '#015949',
  '#018569', '#015175', '#016D85',
  '#097DB5', '#0141C9', '#3D35FD',
  '#0165F5', '#650DC5', '#9101C9',
  '#8531F9', '#89018D', '#BD15A5',
] as const;

export function userAvatarColor(userId?: string | number | null, avatarIndex?: number) {
  const id = String(userId ?? '');
  let index = avatarIndex;
  if (/^\d+$/.test(id)) {
    // Decimal strings may exceed Number.MAX_SAFE_INTEGER.
    index = 0;
    for (const digit of id) index = (index * 10 + Number(digit)) % AVATAR_COLORS.length;
  }
  return (index === undefined ? undefined : AVATAR_COLORS[index]) ?? '#667085';
}

export function avatarLetter(name: string) {
  const first = Array.from(name.trim().normalize('NFC'))[0];
  return Array.from(first?.toUpperCase() ?? '')[0] ?? '';
}
