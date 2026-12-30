type FieldColors = { surface: string; inputBorder: string; accent: string; danger: string };

export function accountFieldStyle(colors: FieldColors, {
  locked = false, busy = false, invalid = false, focused = false,
} = {}) {
  const borderColor = locked ? 'transparent' : invalid ? colors.danger
    : focused && !busy ? colors.accent : colors.inputBorder;
  return {
    minHeight: 52, borderRadius: 16, borderWidth: 1, borderColor,
    backgroundColor: colors.surface, paddingHorizontal: 14,
    opacity: busy && !locked ? 0.6 : 1,
  };
}
