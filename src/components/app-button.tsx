import { ThemedGlassView } from '@/components/themed-glass-view';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { ActionIcon, type ActionIconName } from '@/components/icons/action-icon';
import { useEffect } from 'react';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import {
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

type AppButtonProps = {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  spinIcon?: boolean;
  rightSymbol?: string;
  titleSuffix?: string;
  rightIcon?: ActionIconName;
  nativeGlass?: boolean;
  variant?: 'default' | 'danger' | 'primary' | 'primaryDanger' | 'destructive';
  keepTitleCentered?: boolean;
  compact?: boolean;
  iconOnly?: boolean;
  smallCircle?: boolean;
  titleOffsetX?: number;
};

function SpinningIcon({ name, color }: { name: ActionIconName; color: string }) {
  const angle = useSharedValue(0);
  const reduced = useReducedMotion();
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}deg` }] }));
  useEffect(() => {
    if (reduced) return;
    angle.set(withRepeat(withTiming(360, { duration: 1000, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(angle);
  }, [angle, reduced]);
  return (
    <Animated.View style={style}>
      <ActionIcon name={name} color={color} />
    </Animated.View>
  );
}

export function AppButton({
  title,
  onPress,
  disabled = false,
  loading = false,
  spinIcon = false,
  rightSymbol,
  titleSuffix,
  rightIcon,
  keepTitleCentered = false,
  compact = false,
  iconOnly = false,
  smallCircle = false,
  nativeGlass = false,
  variant = 'default',
  titleOffsetX = 0,
}: AppButtonProps) {
  const colors = useThemeColors();
  const blurTint = useColorScheme() === 'dark' ? 'dark' : 'light';
  const unavailable = disabled || loading;
  const useNativeGlass =
    nativeGlass &&
    !unavailable &&
    isGlassEffectAPIAvailable() &&
    isLiquidGlassAvailable();

  const buttonTint = variant === 'destructive' ? 'rgba(230, 48, 48, 0.21)' : colors.primaryButtonTint;
  const highlighted = variant === 'destructive' || variant === 'primary' || variant === 'primaryDanger';
  const palette = {
    text: variant === 'primary'
      ? colors.primaryButtonText
      : variant === 'destructive' || variant === 'danger' || variant === 'primaryDanger' ? colors.danger : colors.accent,
    edgeTop: colors.glassEdgeTop,
    edgeLeft: colors.glassEdgeLeft,
    edgeShadow: colors.glassEdgeShadow,
    highlight: highlighted ? 'rgba(255, 255, 255, 0.18)' : colors.glassHighlight,
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titleSuffix ? `${title} ${titleSuffix}` : title}
      accessibilityState={{
        disabled: unavailable,
        busy: loading,
      }}
      hitSlop={iconOnly && smallCircle ? { top: 16, right: 16 } : undefined}
      disabled={unavailable}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.compact,
        iconOnly && styles.iconOnly,
        iconOnly && smallCircle && styles.smallCircle,
        {
          opacity: unavailable ? 0.45 : pressed ? 0.75 : 1,
          transform: [
            { scale: pressed ? 0.985 : 1 },
          ],
        },
      ]}
    >
      {useNativeGlass ? (
        <ThemedGlassView
          glassEffectStyle="regular"
          tintColor={highlighted ? buttonTint : undefined}
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.nativeGlass,
          ]}
        />
      ) : (
        <>
          <BlurView
            intensity={15}
            tint={blurTint}
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.blur,
            ]}
          />

          {highlighted && (
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: buttonTint }]}
            />
          )}

          <LinearGradient
            colors={[
              palette.highlight,
              'rgba(255, 255, 255, 0)',
            ]}
            start={{ x: 0.2, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            pointerEvents="none"
            style={styles.highlight}
          />

          <View
            pointerEvents="none"
            style={[
              styles.edge,
              {
                borderTopColor: palette.edgeTop,
                borderLeftColor: palette.edgeLeft,
                borderRightColor: palette.edgeShadow,
                borderBottomColor: palette.edgeShadow,
              },
            ]}
          />
        </>
      )}

      {loading && !iconOnly && !rightIcon && (
        <ActivityIndicator
          color={palette.text}
          size="small"
        />
      )}

      {!iconOnly && (
        <Text
          style={[
            styles.label,
            compact && styles.compactLabel,
            {
              color: palette.text,
              transform: [{ translateX: titleOffsetX }],
            },
          ]}
        >
          {title}{titleSuffix && <Text style={styles.titleSuffix}>{`  ${titleSuffix}`}</Text>}
        </Text>
      )}

      {rightIcon && !iconOnly && !keepTitleCentered && (
        <View pointerEvents="none" style={styles.actionIconSpacer} />
      )}

      {rightIcon && (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={!iconOnly && styles.actionIcon}
        >
          {loading && spinIcon ? (
            <SpinningIcon name={rightIcon} color={palette.text} />
          ) : loading ? (
            <ActivityIndicator color={palette.text} size="small" />
          ) : (
            <ActionIcon name={rightIcon} color={palette.text} size={iconOnly && smallCircle ? 14 : 20} />
          )}
        </View>
      )}

      {rightSymbol && !iconOnly && (
        <View
            pointerEvents="none"
            style={[
            styles.symbolCircle,
            { borderColor: palette.text },
            ]}
        >
            <Text
            accessible={false}
            style={[
                styles.rightSymbol,
                { 
                  color: palette.text,
                },
            ]}
            >
            {rightSymbol}
            </Text>
        </View>
        )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 48,
    paddingVertical: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  smallCircle: { width: 32, height: 32, minHeight: 32, borderRadius: 16 },
  iconOnly: { width: 48, height: 48, padding: 0, paddingHorizontal: 0, paddingVertical: 0 },
  compact: { paddingHorizontal: 6, paddingVertical: 6, gap: 4 },
  compactLabel: { fontSize: 14, flexShrink: 1 },
  blur: {
    opacity: 0.35,
  },
  highlight: {
    position: 'absolute',
    top: 1,
    left: 1,
    right: 1,
    height: '40%',
    borderTopLeftRadius: 11,
    borderTopRightRadius: 11,
  },
  edge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 12,
    borderWidth: 1,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  titleSuffix: { fontVariant: ['tabular-nums'] },
  symbolCircle: {
    position: 'absolute',
    right: 12,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightSymbol: {
    fontSize: 16,
    lineHeight: 20,
    textAlign: 'center',
  },
  nativeGlass: {
    borderRadius: 12,
  },
  actionLabel: {
    flexShrink: 1,
  },
  actionIconSpacer: {
    width: 20,
  },
  actionIcon: {
    position: 'absolute',
    right: 15,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});