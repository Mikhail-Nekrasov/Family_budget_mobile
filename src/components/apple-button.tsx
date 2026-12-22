import * as Apple from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { Platform, useColorScheme } from 'react-native';

export function useAppleAvailable() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'ios') void Apple.isAvailableAsync().then(setAvailable).catch(() => undefined);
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
