import { useThemeColors } from '@/hooks/use-theme-colors';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { IconBadge } from '@/components/icons/icon-badge';
import type { Account } from '@/models/account';
import { formatMoney } from '@/utils/format-money';

type AccountCardProps = {
  account: Account;
  locale: string;
  onLayout?: () => void;
  onPress?: () => void;
  balanceLabel?: string;
  onLongPress?: () => void;
};

function formatBalance(
  account: Account,
  locale: string,
): string {
  return formatMoney(
    account.balanceMinor,
    account.currencyCode,
    locale,
  );
}

export function AccountCard({
  account,
  locale,
  balanceLabel,
  onLayout,
  onPress,
  onLongPress,
}: AccountCardProps) {
  const colors = useThemeColors();

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      onLayout={onLayout}
      onLongPress={onLongPress}
      delayLongPress={500}
      style={({ pressed }) => [
        styles.card,
        {
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <AccountCardSurface />

      <View style={styles.icon}>
        <IconBadge
          kind="account"
          iconKey={account.iconKey}
          color={account.iconColor}
          size={40}
        />
      </View>

      <Text
        style={[
          styles.name,
          { color: colors.textPrimary },
        ]}
      >
        {account.name}
      </Text>

      <Text
        style={[
          styles.balance,
          { color: colors.textPrimary },
        ]}
      >
        {balanceLabel ?? formatBalance(account, locale)}
      </Text>
    </Pressable>
  );
}

export function AccountCardSurface() {
  const colors = useThemeColors();

  return (
    <>
      <BlurView
        intensity={15}
        tint="default"
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.blur,
        ]}
      />

      <LinearGradient
        colors={[
          colors.glassHighlight,
          'rgba(255, 255, 255, 0)',
        ]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        pointerEvents="none"
        style={styles.highlight}
      />

      <View
        pointerEvents="none"
        style={[
          styles.edge,
          {
            borderTopColor: colors.glassEdgeTop,
            borderLeftColor: colors.glassEdgeLeft,
            borderRightColor: colors.glassEdgeShadow,
            borderBottomColor: colors.glassEdgeShadow,
          },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    overflow: 'hidden',
  },
  blur: {
    opacity: 0.6,
  },
  highlight: {
    position: 'absolute',
    top: 1,
    left: 1,
    right: 1,
    height: '10%',
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
  },
  edge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 16,
    borderWidth: 1,
  },
  icon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: {
    flex: 1,
    fontSize: 17,
    fontWeight: '600',
  },
  balance: {
    fontSize: 17,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});