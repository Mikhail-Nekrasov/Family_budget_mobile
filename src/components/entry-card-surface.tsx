import { useThemeColors } from '@/hooks/use-theme-colors';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

export function EntryCardSurface() {
  const colors = useThemeColors();
  const top = colors.glassEdgeTop;
  const left = colors.glassEdgeLeft;
  const shadow = colors.glassEdgeShadow;

  return (
    <>
      <BlurView intensity={15} tint="default" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.blur]} />
      <View pointerEvents="none" style={[
        StyleSheet.absoluteFill,
        { backgroundColor: colors.glassTint },
      ]} />
      <LinearGradient
        colors={[colors.glassHighlight, 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        pointerEvents="none"
        style={styles.highlight}
      />
      <View pointerEvents="none" style={[
        StyleSheet.absoluteFill,
        styles.edge,
        { borderTopColor: top, borderLeftColor: left, borderRightColor: shadow, borderBottomColor: shadow },
      ]} />
    </>
  );
}

const styles = StyleSheet.create({
  blur: { opacity: 0.7 },
  highlight: { position: 'absolute', top: 1, left: 1, right: 1, height: '5%', borderRadius: 15 },
  edge: { borderRadius: 16, borderWidth: 1 },
});
