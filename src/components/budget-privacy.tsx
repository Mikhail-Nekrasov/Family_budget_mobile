import { useLanguage } from '@/hooks/use-language';
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Platform } from 'react-native';

export const privacy = Platform.OS === 'ios' ? requireOptionalNativeModule<{
  start(passcodeHint: string): Promise<number>;
  timeout(): number;
  configure(seconds: number, reason: string): Promise<boolean>;
}>('BudgetPrivacy') : null;

export function PrivacyGate({ children }: PropsWithChildren) {
  const { translations: { security: { passcodeHint } } } = useLanguage();
  const [ready, setReady] = useState(!privacy);
  useEffect(() => {
    if (privacy) void privacy.start(passcodeHint).then(() => setReady(true));
  }, [passcodeHint]);
  return ready ? children : null;
}
