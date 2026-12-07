import { useThemeColors } from '@/hooks/use-theme-colors';
import {
    StyleSheet,
    Text,
    } from 'react-native';

type FieldErrorProps = {
  message?: string;
};

export function FieldError({
  message,
}: FieldErrorProps) {
  const colors = useThemeColors();

  if (!message) {
    return null;
  }

  return (
    <Text
      accessibilityRole="alert"
      style={[
        styles.message,
        { color: colors.danger },
      ]}
    >
      {message}
    </Text>
  );
}

const styles = StyleSheet.create({
  message: {
    fontSize: 13,
    lineHeight: 18,
  },
});