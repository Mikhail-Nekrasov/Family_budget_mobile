import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AccountCardSurface } from '@/components/accounts/account-card';
import { IconBadge } from '@/components/icons/icon-badge';
import { AccountIcon } from '@/components/accounts/account-icon';
import Svg, { Path } from 'react-native-svg';
import { GROUP_ICON_PATHS, type GroupIconKey } from '@/constants/group-icons';
import { iconForeground } from '@/constants/icon-colors';
import { useThemeColors } from '@/hooks/use-theme-colors';

import { Initials, type AvatarIdentity } from '@/components/groups/user-avatar';

export { Initials };

export function AvatarStack({ names, icons, iconColors, users }: { names: string[]; users?: readonly AvatarIdentity[]; icons?: (string | null)[]; iconColors?: (string | null | undefined)[] }) {
  const colors = useThemeColors();
  return (
    <View style={styles.stack} accessibilityLabel={icons ? names.join(', ') : undefined}>
      {names.slice(0, 3).map((name, index) => (
        <View key={index} style={[index > 0 && (icons ? styles.accountOverlap : styles.overlap), { zIndex: 3 - index }]}>
          {icons ? (
            <View style={[styles.account, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <IconBadge kind="account" iconKey={icons[index] ?? 'cash'} size={30} color={iconColors?.[index] ?? null} />
            </View>
          ) : <Initials name={name} userId={users?.[index]?.userId} avatarIndex={users?.[index]?.avatarIndex} invitationId={users?.[index]?.invitationId} requestId={users?.[index]?.requestId} />}
        </View>
      ))}
      {names.length > 3 && <Text style={{ color: colors.textSecondary }}>+{names.length - 3}</Text>}
    </View>
  );
}

export function GroupBadge({ iconKey, iconColor, avatar, userId, avatarIndex, photo, invitationId, requestId }: AvatarIdentity & { iconKey?: string; iconColor?: string | null; avatar?: string }) {
  const colors = useThemeColors();
  return (
    <View style={[styles.icon, { borderColor: colors.border, backgroundColor: iconColor ?? undefined }]}>
      <GroupIcon iconKey={iconKey} color={iconColor ? iconForeground(iconColor) : colors.accent} />
      {!!avatar && <View style={{ position: 'absolute', right: -6, bottom: -5 }}>
        <Initials name={avatar} requestId={requestId} photo={photo} invitationId={invitationId} userId={userId} avatarIndex={avatarIndex} size={24} />
      </View>}
    </View>
  );
}

export function GroupInviteCard({ invitation, title, expiresLabel, ownerId, children }: {
  ownerId?: string;
  invitation: { id?: number; invitedByPhoto?: string | null; invitedByAvatarIndex?: number; applicant?: number | null; iconKey: string; iconColor: string | null; invitedBy: string; expires: number; username?: string | null };
  title: string;
  expiresLabel: string;
  children?: React.ReactNode;
}) {
  const colors = useThemeColors();
  const expires = new Date(invitation.expires);
  const time = expires.toTimeString().slice(0, 5);
  const date = expires.toLocaleDateString('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  });
  return (
    <View style={groupCardLayout}>
      <AccountCardSurface />
      <GroupBadge iconKey={invitation.iconKey} iconColor={invitation.iconColor}
        requestId={invitation.username ? invitation.id : undefined} photo={invitation.invitedByPhoto} userId={invitation.username ? invitation.applicant : ownerId}
        avatarIndex={invitation.username ? undefined : invitation.invitedByAvatarIndex}
        avatar={invitation.username ?? invitation.invitedBy} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: '600' }}>{title}</Text>
        {!!invitation.username && <Text style={{ color: colors.textPrimary }}>{invitation.username}</Text>}
        <Text style={{ color: colors.textSecondary }}>{expiresLabel} {date} {time}</Text>
      </View>
      {children}
    </View>
  );
}

export function GroupCard({ name, members, onPress, onLongPress, iconKey, iconColor }: { name: string; members: readonly (AvatarIdentity & { username: string })[]; onPress?: () => void; onLongPress?: () => void; iconKey?: string; iconColor?: string | null }) {
  const colors = useThemeColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} onLongPress={onLongPress} delayLongPress={500}
      style={({ pressed }) => [groupCardLayout, pressed && { opacity: 0.75 }]}>
      <AccountCardSurface />
      <GroupBadge iconKey={iconKey} iconColor={iconColor} />
      <Text style={[styles.title, { color: colors.textPrimary }]}>{name}</Text>
      <AvatarStack names={members.map(member => member.username)} users={members} />
    </Pressable>
  );
}

export function GroupIcon({ iconKey = 'groups', color, size = 24 }: { iconKey?: string; color: string; size?: number }) {
  if (!Object.hasOwn(GROUP_ICON_PATHS, iconKey)) {
    return <AccountIcon iconKey={iconKey} color={color} size={size} />;
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path d={GROUP_ICON_PATHS[iconKey as GroupIconKey]} fill="none" stroke={color}
        strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export const groupCardLayout = {
  minHeight: 56,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 12,
  paddingHorizontal: 16,
  paddingVertical: 10,
  borderRadius: 16,
  overflow: 'hidden',
} as const;

const styles = StyleSheet.create({
  title: { flex: 1, fontWeight: '600', fontSize: 16 },
  icon: { width: 40, height: 40, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  account: { width: 32, height: 32, borderWidth: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  stack: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  overlap: { marginLeft: -25 },
  accountOverlap: { marginLeft: -19 },
});
