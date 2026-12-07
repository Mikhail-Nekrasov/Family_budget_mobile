import { useThemeColors } from '@/hooks/use-theme-colors';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';

type Props = {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  formLabel?: boolean;
};

export function AppSwitch({ label, value, onValueChange, disabled, formLabel }: Props) {
  const colors = useThemeColors();
  const off = colors.switchTrackOff;

  return (
    <View style={styles.row}>
      <Text style={[styles.label, formLabel && styles.formLabel, { color: colors.textPrimary }]}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: off, true: '#32965D' }}
        ios_backgroundColor={off}
        thumbColor={Platform.OS === 'ios' ? undefined : '#FFFFFF'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  formLabel: { fontSize: 15, textAlign: 'left' },
  label: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'right',
  },
});
