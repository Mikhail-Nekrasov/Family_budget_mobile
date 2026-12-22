import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Platform } from 'react-native';

export const privacy = Platform.OS === 'ios' ? requireOptionalNativeModule<{
  start(): Promise<number>;
  timeout(): number;
  configure(seconds: number, reason: string): Promise<boolean>;
}>('BudgetPrivacy') : null;

export function PrivacyGate({ children }: PropsWithChildren) {
  const [ready, setReady] = useState(!privacy);
  useEffect(() => {
    if (privacy) void privacy.start().then(() => setReady(true));
  }, []);
  return ready ? children : null;
}
