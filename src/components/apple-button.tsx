import * as Apple from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { Platform, useColorScheme } from 'react-native';

let cached: boolean | undefined;
let checking: Promise<boolean> | undefined;
export function checkAppleAvailable() {
  if (Platform.OS !== 'ios') return Promise.resolve(false);
  return checking ??= Apple.isAvailableAsync().then(value => {
    cached = value;
    return value;
  }).catch(() => { checking = undefined; return false; });
}

export function useAppleAvailable() {
  const [available, setAvailable] = useState(cached ?? false);
  useEffect(() => {
    void checkAppleAvailable().then(setAvailable);
  }, []);
  return available;
}

export function AppleButton({ busy, press }: { busy: boolean; press: () => void }) {
  const dark = useColorScheme() === 'dark';
  return <Apple.AppleAuthenticationButton
    buttonStyle={dark ? Apple.AppleAuthenticationButtonStyle.WHITE : Apple.AppleAuthenticationButtonStyle.BLACK}
    buttonType={Apple.AppleAuthenticationButtonType.CONTINUE}
    cornerRadius={24}
    style={{ width: '100%', height: 50, opacity: busy ? 0.5 : 1 }}
    onPress={() => { if (!busy) press(); }} />;
}
