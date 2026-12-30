import { StyleSheet, Text, View, type ViewProps } from 'react-native';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { MessageTone } from '@/utils/message-tone';

type Props = Pick<ViewProps, 'style' | 'onLayout'> & {
  children: string;
  tone?: MessageTone;
  subdued?: boolean;
  reserve?: readonly string[];
};

export function InfoMessage({ children, tone = 'info', subdued = false, reserve, style, onLayout }: Props) {
  const colors = useThemeColors();
  const borderColor = { info: 'transparent', warning: '#DF882B', error: colors.danger, success: '#319457' }[tone];
  if (!children && !reserve) return null;
  return (
    <View onLayout={onLayout} style={[styles.box, { backgroundColor: subdued ? 'transparent' : colors.surface, borderColor },
      !children && styles.hidden, style]}>
      <View>
        {reserve && (
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            style={[styles.measure, styles.hidden]}>
            {reserve.map((label, index) => <Text key={index} style={[styles.text, styles.sample]}>{label}</Text>)}
          </View>
        )}
        {!!children && (
          <Text accessibilityLiveRegion="polite" accessibilityRole={tone === 'error' ? 'alert' : undefined}
            style={[styles.text, { color: subdued ? colors.textSecondary : colors.textPrimary }, reserve && StyleSheet.absoluteFill]}>{children}</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'stretch', borderRadius: 16, borderWidth: 1, padding: 14 },
  text: { fontSize: 16, textAlign: 'left' },
  hidden: { opacity: 0 },
  measure: { flexDirection: 'row' },
  sample: { width: '100%', marginRight: '-100%' },
});
