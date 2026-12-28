import { Image } from 'expo-image';
import { usePhotos } from '@/components/groups/avatar-photos';
import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { isDeletedUser } from '@/utils/deleted-user';
import { avatarLetter, userAvatarColor } from '@/utils/user-avatar';

export type AvatarIdentity = { userId?: string | number | null; avatarIndex?: number; requestId?: number; invitationId?: number; photo?: string | null };

export function Initials({ name, userId, avatarIndex, requestId, invitationId, photo, size = 36 }: AvatarIdentity & {
  name: string; size?: number;
}) {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const deleted = isDeletedUser(name);
  const { photos } = usePhotos();
  const key = invitationId != null ? 'i' + invitationId : 'u' + userId;
  const applicant = requestId != null ? photos['r' + requestId]?.image : undefined;
  const jpeg = deleted ? undefined : photo ?? applicant ?? photos[key]?.image;
  const letter = deleted ? '' : avatarLetter(name);
  const small = size < 24;
  return (
    <View accessible accessibilityLabel={deleted ? translations.sharing.deletedUser : name.trim() || translations.groups.member}
      style={{ width: size, height: size, borderRadius: size / 2, borderWidth: small ? 2 : 1,
        borderColor: colors.surface, justifyContent: 'center', alignItems: 'center',
        backgroundColor: userAvatarColor(deleted ? null : userId, deleted ? undefined : avatarIndex) }}>
      {jpeg ? (
        <Image source={{ uri: 'data:image/jpeg;base64,' + jpeg }} cachePolicy="none" transition={0}
          style={{ width: size - (small ? 4 : 2), height: size - (small ? 4 : 2), borderRadius: size / 2 }} />
      ) : letter ? (
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: '#FFFFFF', fontSize: Math.floor(size * 0.46),
          fontWeight: '600', includeFontPadding: false }}>{letter}</Text>
      ) : (
        <Svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" accessible={false}>
          <Path d="M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM4 21c0-5 3-7 8-7s8 2 8 7"
            fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" />
        </Svg>
      )}
    </View>
  );
}
