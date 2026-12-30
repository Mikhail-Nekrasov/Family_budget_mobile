import { useState } from 'react';
import { Pressable, Text, TextInput, type TextInputProps, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { accountFieldStyle } from '@/utils/account-field';

export function AccountInput({ invalid, locked, ...props }: Omit<TextInputProps, 'style' | 'onFocus' | 'onBlur'> & {
  invalid?: boolean; locked?: boolean;
}) {
  const colors = useThemeColors();
  const [focused, setFocused] = useState(false);
  return <TextInput {...props}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={[accountFieldStyle(colors, { invalid, focused, locked: locked || props.readOnly, busy: props.editable === false }),
      { color: colors.textPrimary, fontSize: 16 }]} />;
}

export function PasswordField({ label, value, change, disabled, current = false, invalid, activate, autoFocus }: {
  invalid?: boolean; activate?: () => void; autoFocus?: boolean;
  label: string; value: string; change: (s: string) => void; disabled: boolean; current?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const c = useThemeColors();
  const { translations: { auth } } = useLanguage();
  return <View style={[accountFieldStyle(c, { busy: disabled, invalid, focused: focused && !activate }),
    { flexDirection: 'row', alignItems: 'center', paddingRight: 0 }]}>
    {activate ? (
      <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
        onPress={activate} style={{ flex: 1, minHeight: 50, justifyContent: 'center' }}>
        <Text numberOfLines={1} style={{ color: value ? c.textPrimary : c.textSecondary, fontSize: 16 }}>
          {value ? (visible ? value : '•'.repeat(Array.from(value).length)) : label}
        </Text>
      </Pressable>
    ) : (
    <TextInput onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} autoFocus={autoFocus} autoComplete={current ? 'current-password' : 'new-password'} accessibilityLabel={label}
      autoCorrect={false} autoCapitalize="none" style={{ flex: 1, minHeight: 50, color: c.textPrimary, fontSize: 16 }}
      placeholderTextColor={c.textSecondary} placeholder={label} value={value}
      onChangeText={change} secureTextEntry={!visible} editable={!disabled} />
    )}
    <Pressable accessibilityRole="button" accessibilityLabel={visible ? auth.hidePassword : auth.showPassword}
      disabled={disabled} style={{ padding: 14 }} onPress={() => setVisible(!visible)}>
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={c.textSecondary} strokeWidth={1.7}>
        <Path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
        <Circle cx={12} cy={12} r={2.5} />
        {visible && <Path d="m3 3 18 18" />}
      </Svg>
    </Pressable>
  </View>;
}

export function Strength({ password }: { password: string }) {
  const { translations: { security: s } } = useLanguage();
  const c = useThemeColors();
  const length = Array.from(password).length;
  const level = length < 8 || length > 128 || !password.trim() || /^(.)\1+$/su.test(password) ? 0 : length < 15 ? 1 : 2;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
    <View style={{ minWidth: 86, gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: 3 }}>{[0,1,2].map(n =>
        <View key={n} style={{ flex: 1, height: 5, borderRadius: 3,
          backgroundColor: password && n <= level ? ['#cd4545','#e59d17','#319457'][level] : c.border }} />)}</View>
      {!!password && <Text style={{ color: c.textSecondary }}>{[s.weak,s.medium,s.good][level]}</Text>}
    </View>
    <Text style={{ flex: 1, color: c.textSecondary }}>{s.strength}</Text>
  </View>;
}
