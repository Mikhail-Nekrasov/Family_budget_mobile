import { isDeletedUser } from '@/utils/deleted-user';
import { StyleSheet, Text, View } from 'react-native';

import { useBudgetAuth } from '@/components/budget-auth';
import Svg, { Path } from 'react-native-svg';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export function OperationAuthorBadge({ id, name }: { id?: number | null; name?: string | null }) {
  const { user } = useBudgetAuth();
  const colors = useThemeColors();
  const { translations } = useLanguage();
  const author = name?.trim();
  if (id == null || !user || String(id) === user.userId) return null;
  const deleted = isDeletedUser(author);
  const initials = author?.split(/[\s._-]+/u).filter(Boolean).slice(0, 2)
    .map((part) => Array.from(part)[0]).join('').toLocaleUpperCase();

  return (
    <View accessible accessibilityLabel={deleted ? translations.sharing.deletedUser : author || translations.groups.member}
      style={[styles.badge, { borderColor: colors.surface, backgroundColor: colors.calculatorKey }]}>
      {deleted ? (
        <Svg width={13} height={13} viewBox="0 0 24 24">
          <Path fill={colors.textPrimary} d="M8 2a4.6 4.6 0 1 0 0 9.2A4.6 4.6 0 1 0 8 2M1 21v-2a7 6 0 0 1 14 0v2Z" />
          <Path stroke={colors.textPrimary} strokeWidth={2.7} strokeLinecap="round" d="M16 6l6 6m-6 0 6-6" />
        </Svg>
      ) : initials ? <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 9, fontWeight: '700' }}>
        {initials}
      </Text> : <Svg width={13} height={13} viewBox="0 0 16 16"><Path d="M8 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM3 14c0-2.8 2.2-4.5 5-4.5s5 1.7 5 4.5" fill="none" stroke={colors.textPrimary} strokeWidth={1.5} /></Svg>}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute', top: -4, left: -4, width: 23, height: 23, borderRadius: 12,
    borderWidth: 2, alignItems: 'center', justifyContent: 'center',
  },
});
