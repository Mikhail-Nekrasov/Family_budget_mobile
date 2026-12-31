import { useDisplayPreferences } from '@/components/display-preferences';
import { StyleSheet, Text, View } from 'react-native';
import { useThemeColors } from '@/hooks/use-theme-colors';

type Props = {
  children: string;
  variant: 'title' | 'section' | 'label' | 'value';
  inset?: boolean;
  heading?: boolean;
};

export function PickerCaption({ children, variant, inset, heading }: Props) {
  const { settings: { plainBackground } } = useDisplayPreferences();
  const colors = useThemeColors();
  const header = heading || variant === 'title' || variant === 'section';
  return (
    <View style={[styles.box, variant === 'value' && styles.center, { backgroundColor: plainBackground ? 'transparent' : colors.surface }, inset && styles.inset,
      inset && variant === 'title' && styles.top, heading && styles.group]}>
      <Text accessibilityRole={header ? 'header' : undefined}
        style={[styles[variant], { color: colors.textPrimary }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  center: { alignSelf: 'center' },
  inset: { marginHorizontal: 20, marginBottom: 8 },
  top: { marginTop: 12 },
  group: { marginHorizontal: 4, marginTop: 8, marginBottom: 6 },
  title: { fontSize: 24, fontWeight: '600' },
  section: { fontSize: 17, fontWeight: '600' },
  label: { fontSize: 15, fontWeight: '600' },
  value: { textAlign: 'center', fontSize: 16 },
});
