import { Switch, Text, View } from 'react-native';

import type { GroupMember, OperationPermissions } from '@/api/api-groups';
import { Initials } from '@/components/groups/group-card';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export type OperationPermissionField = 'ownOperations' | 'otherOperations';

export function OperationPermissionsTable({ members, permissions, ready, disabled, onChange }: {
  members: readonly GroupMember[];
  permissions: readonly OperationPermissions[];
  ready: boolean;
  disabled: (rights: OperationPermissions, field: OperationPermissionField) => boolean;
  onChange: (rights: OperationPermissions, field: OperationPermissionField, value: boolean) => void;
}) {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const labels = translations.sharing;
  const muted = { color: colors.textSecondary };
  const heading = { ...muted, flex: 1 };
  const surface = { backgroundColor: colors.surface, borderRadius: 16, padding: 12 };
  const cell = { flex: 1, alignItems: 'center' } as const;

  return (
    <View style={[surface, { gap: 8, marginTop: 12 }]}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Text style={heading}>{labels.username}</Text>
        <Text style={heading}>{translations.groups.ownOperations}</Text>
        <Text style={heading}>{translations.groups.otherOperations}</Text>
      </View>
      {ready && members.length === 0 && (
        <Text style={muted}>{labels.noOtherMembers}</Text>
      )}
      {members.map((member) => {
        const rights = permissions.find(({ userId }) => userId === member.userId);
        if (!rights) return null;
        return (
          <View key={member.userId} style={{ ...surface, padding: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Initials userId={member.userId} name={member.username} size={24} />
              <Text style={{ flexShrink: 1, color: colors.textPrimary }}>{member.username}</Text>
            </View>
            <View style={cell}><Switch accessibilityLabel={`${member.username}: ${translations.groups.ownOperations}`}
              value={rights.ownOperations} disabled={disabled(rights, 'ownOperations')}
              onValueChange={(value) => onChange(rights, 'ownOperations', value)} /></View>
            <View style={cell}><Switch accessibilityLabel={`${member.username}: ${translations.groups.otherOperations}`}
              value={rights.otherOperations} disabled={disabled(rights, 'otherOperations')}
              onValueChange={(value) => onChange(rights, 'otherOperations', value)} /></View>
          </View>
        );
      })}
    </View>
  );
}
