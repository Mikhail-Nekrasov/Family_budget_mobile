import { hasAccountProfile, warmAccount } from '@/api/account-profile';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import * as SplashScreen from 'expo-splash-screen';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useLayoutEffect, useState, type PropsWithChildren } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { ScreenBackground } from '@/components/screen-background';
import type { StartupPhase } from '@/components/startup-layout';
import { useLanguage } from '@/hooks/use-language';
import {
  initializeProfileBudget,
  isProfileBudgetInitialized,
  UnsupportedSharedBudgetError,
} from '@/services/initialize-profile-budget';

export function ProfileBudgetBootstrap({ children, onPhaseChange }: PropsWithChildren<{
  onPhaseChange: (phase: StartupPhase) => void;
}>) {
  const database = useSQLiteContext();
  const { user, text, busy, needsSignIn, reauthenticate, signOut, withBudgetSession } = useBudgetAuth();
  const { translations } = useLanguage();
  const color = useThemeColors().textPrimary;
  const [progress, setProgress] = useState<'checking' | 'ready' | keyof typeof translations.bootstrap>('checking');
  const [retry, setRetry] = useState(0);
  function retryBootstrap() {
    setProgress('checking');
    setRetry((previous) => previous + 1);
  }
  const userId = user?.userId;
  const ready = progress === 'ready';
  const loading = progress === 'checking' || progress === 'loading';

  useLayoutEffect(() => {
    onPhaseChange(ready ? 'navigation' : loading ? 'loading' : 'failure');
  }, [loading, onPhaseChange, ready]);

  useEffect(() => {
    if (!userId || ready) return;
    let active = true;
    let running = false;

    async function start() {
      if (!active || running || !userId) return;
      running = true;
      try {
        async function prepareAccount(id: string) {
          if (hasAccountProfile(id)) return;
          const state = await getNetworkStateAsync().catch(() => null);
          if (!active || !state || state.isConnected === false || state.isInternetReachable === false) return;
          // Bound the cold-cache wait. Offline budgets never depend on the security endpoint.
          await Promise.race([warmAccount(id), new Promise(resolve => setTimeout(resolve, 1800))]);
        }
        if (await isProfileBudgetInitialized(database)) {
          await prepareAccount(userId);
          if (active) setProgress('ready');
          return;
        }
        if (!active) return;
        if (needsSignIn) {
          setProgress('failed');
          return;
        }

        const network = await getNetworkStateAsync();
        if (!active) return;
        if (network.isConnected === false || network.isInternetReachable === false) {
          setProgress('offline');
          return;
        }

        setProgress('loading');
        await withBudgetSession(userId, (headers) => initializeProfileBudget(database, headers));
        await prepareAccount(userId);
        if (active) setProgress('ready');
      } catch (error) {
        if (active) setProgress(error instanceof UnsupportedSharedBudgetError ? 'shared' : 'failed');
      } finally {
        running = false;
      }
    }

    void start();
    const subscription = addNetworkStateListener((network) => {
      if (network.isConnected && network.isInternetReachable !== false) void start();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [database, needsSignIn, ready, retry, userId, withBudgetSession]);

  useEffect(() => {
    if (!loading && !ready) {
      void SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [loading, ready]);

  if (progress === 'ready') return children;
  if (progress === 'checking' || progress === 'loading') return null;

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.content}>
        <Text accessibilityLiveRegion="polite" style={{ color }}>{translations.bootstrap[progress]}</Text>
        {needsSignIn
          ? <AppButton title={text.signInAgain} onPress={reauthenticate} disabled={busy} />
          : <AppButton title={text.retry} onPress={retryBootstrap} disabled={busy} />}
        <AppButton title={text.signOut} onPress={signOut} disabled={busy} />
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 24, justifyContent: 'center', gap: 14 },
});
