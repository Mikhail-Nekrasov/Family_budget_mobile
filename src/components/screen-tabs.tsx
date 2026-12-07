import { ThemedGlassView } from '@/components/themed-glass-view';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { BlurView } from 'expo-blur';
import {
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

type TabOption<Value extends string> = {
  value: Value;
  label: string;
};

type ScreenTabsProps<Value extends string> = {
  options: readonly TabOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  style?: StyleProp<ViewStyle>;
  singleLine?: boolean;
};

export function ScreenTabs<Value extends string>({
  options,
  value,
  onChange,
  style,
  singleLine = false,
}: ScreenTabsProps<Value>) {
  const dark = useColorScheme() === 'dark';
  const colors = useThemeColors();
  const useNativeGlass =
    isGlassEffectAPIAvailable() &&
    isLiquidGlassAvailable();

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.container,
        { borderBottomColor: colors.border },
        style,
      ]}
    >
      {options.map((option) => {
        const selected = option.value === value;

        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.tab,
              {
                borderBottomColor: selected
                  ? colors.glassEdgeShadow
                  : 'transparent',
                opacity: useNativeGlass && selected
                  ? 1
                  : pressed
                    ? 0.6
                    : 1,
              },
            ]}
          >
            {selected && (
              useNativeGlass ? (
                <ThemedGlassView
                  glassEffectStyle="regular"
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    styles.nativeGlass,
                  ]}
                />
              ) : (
                <>
                    <BlurView
                      intensity={10}
                      tint={dark ? 'dark' : 'light'}
                      pointerEvents="none"
                      style={[
                        StyleSheet.absoluteFill,
                        { opacity: 0.5 },
                      ]}
                    />

                    <LinearGradient
                      colors={[
                        colors.glassHighlight,
                        'rgba(255, 255, 255, 0)',
                      ]}
                      start={{ x: 0.2, y: 0 }}
                      end={{ x: 0.4, y: 1 }}
                      pointerEvents="none"
                      style={styles.glassHighlight}
                    />

                    <View
                      pointerEvents="none"
                      style={[
                        styles.glassEdge,
                        {
                          borderTopColor: colors.glassEdgeTop,
                          borderLeftColor: colors.glassEdgeLeft,
                          borderRightColor: colors.glassEdgeShadow,
                        },
                      ]}
                    />
                </>
              )
            )}
            <Text
              numberOfLines={singleLine ? 1 : undefined}
              adjustsFontSizeToFit={singleLine}
              minimumFontScale={singleLine ? 0.7 : undefined}
              style={[
                styles.label,
                {
                  color: selected
                    ? colors.accent
                    : colors.textSecondary,
                  fontWeight: selected ? '600' : '400',
                },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  tab: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 12,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderBottomWidth: 1,
    overflow: 'hidden',
  },
  label: {
    fontSize: 20,
  },
  glassEdge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  glassHighlight: {
    position: 'absolute',
    top: 1,
    left: 1,
    right: 1,
    height: '200%',
    borderTopLeftRadius: 11,
    borderTopRightRadius: 11,
  },
  nativeGlass: {
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
});