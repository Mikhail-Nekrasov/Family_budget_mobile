import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { reportDelayedScreens } from '@/services/startup-diagnostics';
import { Platform, StyleSheet, View } from 'react-native';

import { useBudgetAuth } from '@/components/budget-auth';
import { AnimatedSplashOverlay } from '@/components/animated-icon';

const STARTUP_SCREENS = ['home', 'accounts', 'categories', 'exchangeRates', 'settings', 'analytics', 'groups'] as const;
const STARTUP_TIMEOUT_MS = 3_000;
type StartupScreen = (typeof STARTUP_SCREENS)[number];

export const startupPreloadEnabled = Platform.OS !== 'web';

const StartupContext = createContext<((screen: StartupScreen) => void) | null>(null);

export type StartupPhase = 'loading' | 'navigation' | 'failure';

export function StartupLayout({ children, phase }: { children: ReactNode; phase: StartupPhase }) {
  const { pandaIndex } = useBudgetAuth();
  const [ready, setReady] = useState(!startupPreloadEnabled);
  const [progress, setProgress] = useState(0);
  const finished = useRef(false);
  const pending = useRef(new Set<StartupScreen>(STARTUP_SCREENS));

  const markReady = useCallback((screen: StartupScreen) => {
    if (finished.current) return;
    if (!pending.current.delete(screen)) return;

    setProgress((STARTUP_SCREENS.length - pending.current.size) / STARTUP_SCREENS.length);

    if (pending.current.size === 0) {
      finished.current = true;
      setReady(true);
    }
  }, []);

  useEffect(() => {
    if (ready || phase !== 'navigation') return;
    const timer = setTimeout(() => {
      if (finished.current) return;
      if (__DEV__) reportDelayedScreens([...pending.current]);
      finished.current = true;
      setReady(true);
    }, STARTUP_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase, ready]);

  return (
    <StartupContext.Provider value={startupPreloadEnabled ? markReady : null}>
      {children}
      {phase !== 'failure' && (
        <AnimatedSplashOverlay pandaIndex={pandaIndex} ready={phase === 'navigation' && ready} progress={0.15 + progress * 0.85} />
      )}
    </StartupContext.Provider>
  );
}

export function useStartupScreenLayout(screen: StartupScreen, ready: boolean) {
  const markReady = useContext(StartupContext);
  return ready && markReady ? () => markReady(screen) : undefined;
}

export function StartupEmptyLayout({ onLayout }: { onLayout?: () => void }) {
  return onLayout ? (
    <View
      collapsable={false}
      pointerEvents="none"
      onLayout={onLayout}
      style={styles.emptyMarker}
    />
  ) : null;
}

const styles = StyleSheet.create({
  emptyMarker: { position: 'absolute', width: 1, height: 1 },
});
