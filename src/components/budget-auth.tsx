import { activateSettings, migrateProfileSettings, releaseSettings } from '@/services/profile-settings';
import { InfoMessage } from '@/components/info-message';
import { consentRevoked, observeConsent } from '@/api/apple-consent';
import { activateAccount, clearAccountProfile, warmAccount } from '@/api/account-profile';
import { AppleButton, checkAppleAvailable, useAppleAvailable } from './apple-button';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type PropsWithChildren } from 'react';
import { AppState, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  appleLogin, closeServerSession, confirmRegistration, ensureProfileSession, flushPendingRevocations, lockLocalProfile, logIn, openBudgetSession,
  knownSettingsProfiles, checkErasedProfiles, finishErasure, recover, scheduleErasure, profileDatabaseName, readLocalProfile, requestRegistrationCode, verifyRegistrationCode, type AuthUser,
} from '@/api/api-auth';
import { AccountInput, PasswordField, Strength } from '@/components/password-fields';
import { ApiError } from '@/api/api-error';
import { getPandaFrame, LOGIN_PANDAS, SPLASH_FRAME } from '@/components/login-pandas';
import { AppButton } from '@/components/app-button';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import type { Messages } from '@/i18n/en';
import { createBudgetSessionQueue } from '@/services/budget-session-queue';

export class BudgetSessionBusyError extends Error {
  constructor() {
    super('Another budget request is using the session');
    this.name = 'BudgetSessionBusyError';
  }
}

const REGISTRATION_CODE_COOLDOWN_MS = 60_000;

type Texts = Messages['auth'];
type AuthAction =
  | { kind: 'apple'; details?: Parameters<typeof appleLogin>[0] }
  | { kind: 'recover'; step: 'code' | 'verify' | 'finish'; body: Record<string, string> }
  | { kind: 'login'; identifier: string; password: string; byEmail: boolean }
  | { kind: 'requestCode'; email: string }
  | ({ kind: 'verifyCode' } & Parameters<typeof verifyRegistrationCode>[0])
  | ({ kind: 'register' } & Parameters<typeof confirmRegistration>[0]);
type AuthResult = string | true | false;
type Profile = { user: AuthUser; databaseName: string };
type Auth = {
  pandaIndex: number;
  cyclePanda: () => void;
  text: Texts;
  user: AuthUser | null;
  databaseName: string | null;
  busy: boolean;
  error: string | null;
  needsSignIn: boolean;
  eraseLocal: () => void;
  blockedUntil: number;
  signOut: () => void;
  reauthenticate: () => void;
  withBudgetSession: <T>(userId: string, work: (headers: Record<string, string>) => Promise<T>) => Promise<T>;
};

const Context = createContext<Auth | null>(null);

export function useBudgetAuth() {
  const auth = useContext(Context);
  if (!auth) throw new Error('BudgetAuthProvider is missing');
  return auth;
}

export function BudgetAuthProvider({ children }: PropsWithChildren) {
  const { translations } = useLanguage();
  const text = translations.auth;
  const [blockedUntil, setBlockedUntil] = useState(0);
  const [deleted, setDeleted] = useState(false);
  const [erasing, setErasing] = useState<string | null>(null);
  const security = translations.security;
  const [pandaIndex, setPandaIndex] = useState(0);
  const verifyConsent = useRef<(notified: boolean) => Promise<boolean>>(async () => false);
  const [revoked, setRevoked] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [boot, setBoot] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [busy, setBusy] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [reauth, setReauth] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enqueueSession] = useState(createBudgetSessionQueue);
  const sessionWork = useRef<Promise<void>>(Promise.resolve());
  // Session traffic serializes cookie access without disabling unrelated controls.
  const sessionActive = useRef(false);
  const pendingCheck = useRef<boolean | null>(null);
  const foreground = useRef(false);
  const background = useRef(false);
  const retryReconnect = useRef<(() => void) | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    if (!erasing) return;
    let active = true;
    async function purge(name: string) {
      await releaseSettings();
      await scheduleErasure(name);
      await finishErasure();
      if (active) { setErasing(null); setBoot('ready'); }
    }
    void purge(erasing).catch(() => { if (active) setBoot('failed'); });
    return () => { active = false; };
  }, [erasing]);
  const eraseLocal = useCallback((name: string) => {
    generation.current += 1;
    clearAccountProfile();
    setDeleted(true);
    setError(null);
    setProfile(null);
    setNeedsSignIn(false);
    setReauth(false);
    setBoot('loading');
    setErasing(name);
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      if (Platform.OS !== 'web') await Promise.all([finishErasure(), checkAppleAvailable()]);
      if (Platform.OS !== 'web') await migrateProfileSettings(knownSettingsProfiles);
      const local = Platform.OS === 'web' ? null : await readLocalProfile();
      if (local && await consentRevoked(local)) {
        await lockLocalProfile();
        clearAccountProfile();
        setRevoked(true);
        setBoot('ready');
        return;
      }
      if (local) {
        const databaseName = await profileDatabaseName(local.user.userId);
        await activateAccount(local.user.userId, databaseName);
        await activateSettings(databaseName);
        setProfile({ user: local.user, databaseName });
        setNeedsSignIn(local.token === null);
      }
      setBoot('ready');
    } catch {
      setBoot('failed');
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadProfile);
  }, [loadProfile]);

  useEffect(() => {
    if (boot !== 'ready' || Platform.OS === 'web') return;
    let active = true;
    async function reconnect() {
      if (!active) return;
      if (foreground.current || sessionActive.current || background.current) {
        retryReconnect.current = () => { void reconnect(); };
        return;
      }
      retryReconnect.current = null;
      background.current = true;
      const revision = generation.current;
      sessionWork.current = sessionWork.current.then(async () => {
        try {
          const local = await readLocalProfile();
          if (revision !== generation.current) return;
          if (local?.token) {
            const user = await ensureProfileSession(local.user.userId);
            if (active && revision === generation.current) {
              setNeedsSignIn(!user);
              if (user) void warmAccount(user.userId);
            }
          }
        } catch (problem) {
          if (problem instanceof ApiError && problem.status === 410 && problem.path === '/api/auth/mobile/restore' && revision === generation.current) {
            const local = await readLocalProfile();
            if (local) {
              const name = await profileDatabaseName(local.user.userId);
              if (active && revision === generation.current) eraseLocal(name);
            }
            return;
          }
          // Offline and temporary server failures leave the local budget available.
        }
        try {
          await flushPendingRevocations().catch(() => undefined);
          const current = () => active && revision === generation.current;
          const erasedId = await checkErasedProfiles(current);
          if (erasedId && current()) {
            const name = await profileDatabaseName(erasedId);
            if (current()) eraseLocal(name);
          }
        } catch {
          // Keep the queued revocations for the next connection.
        }
      }).finally(() => {
        background.current = false;
        retryReconnect.current?.();
      });
    }

    void getNetworkStateAsync().then((state) => {
      if (state.isConnected !== false && state.isInternetReachable !== false) void reconnect();
    }).catch(() => undefined);
    const network = addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) void reconnect();
    });
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void verifyConsent.current(false).then(() => { void reconnect(); });
    });
    return () => {
      active = false;
      retryReconnect.current = null;
      network.remove();
      app.remove();
    };
  }, [boot, eraseLocal]);

  async function submit(action: AuthAction): Promise<AuthResult> {
    if (foreground.current) return false;
    if (action.kind === 'register' && action.password !== action.passwordConfirm) {
      setError(text.mismatch);
      return false;
    }
    if (profile && action.kind !== 'apple' && action.kind !== 'recover' && (action.kind !== 'login' || action.byEmail || profile.user.username !== action.identifier)) {
      setError(text.sameProfile);
      return false;
    }

    foreground.current = true;
    setBusy(true);
    setError(null);
    try {
      const revision = generation.current;
      await enqueueSession.settled();
      await sessionWork.current;
      if (revision !== generation.current) return false;
      const state = await getNetworkStateAsync();
      if (state.isConnected === false || state.isInternetReachable === false) {
        setError(text.offline);
        return false;
      }
      if (action.kind === 'recover') return await recover(action.step, action.body);
      if (action.kind === 'requestCode') {
        return await requestRegistrationCode(action.email);
      }
      if (action.kind === 'verifyCode') {
        return await verifyRegistrationCode({ email: action.email, challengeId: action.challengeId, code: action.code });
      }
      if (action.kind === 'register') {
        await confirmRegistration({
          email: action.email, verificationToken: action.verificationToken,
          username: action.username, password: action.password, passwordConfirm: action.passwordConfirm,
        });
      }
      try {
        const user = action.kind === 'apple' ? await appleLogin(action.details) : await logIn(action.kind === 'register' ? action.email : action.identifier,
          action.password, action.kind === 'register' || action.byEmail);
        if (!user) return false;
        if (typeof user === 'string') {
          if (profile) { setError(text.sameProfile); return false; }
          return user;
        }
        const databaseName = await profileDatabaseName(user.userId);
        await activateAccount(user.userId, databaseName);
        await activateSettings(databaseName);
        void warmAccount(user.userId);
        setRevoked(false);
        setProfile({ user, databaseName });
        setReauth(false);
        setNeedsSignIn(false);
      } catch (failure) {
        if (action.kind === 'register') return true;
        throw failure;
      }
      void flushPendingRevocations().catch(() => undefined);
      return true;
    } catch (failure) {
      if (failure instanceof ApiError) {
        const { status, message } = failure;
        const requestingCode = action.kind === 'requestCode' || (action.kind === 'recover' && action.step === 'code');
        if (status === 429 && action.kind === 'login') {
          const seconds = Number((failure.data as {retryAfter?: number})?.retryAfter) || 60;
          setBlockedUntil(Date.now() + seconds * 1000);
          setError(security.wait);
        } else if (message === 'COMMON_PASSWORD') setError(security.commonPassword);
        else if (message === 'BREACHED_PASSWORD') setError(security.breached);
        else if (message === 'APPLE_UNAVAILABLE') setError(text.appleUnavailable);
        else if (message === 'EMAIL_STATUS_UNKNOWN') setError(text.deliveryUnknown);
        else if (message === 'APPLE_INVALID') setError(text.retryApple);
        else if (message === 'APPLE_CONFLICT') setError(text.appleConflict);
        else if (message === 'WRONG_PASSWORD') setError(text.credentials);
        else if (status === 409 && action.kind === 'apple') setError(text.registrationConflict);
        else if (message === 'INVALID_USERNAME') setError(security.invalidName);
        else if (message === 'REUSED_PASSWORD') setError(security.different);
        else if (message === 'INVALID_CODE' && action.kind === 'recover' && action.step === 'finish') return 'expired';
        else if (message === 'INVALID_CODE') setError(text.invalidCode);
        else if (status === 429) setError(security.wait);
        else if (action.kind === 'login' && status === 401) setError(profile ? text.credentials : text.invalidLogin);
        else if (requestingCode && status === 400 && message === 'Enter a valid email address') setError(text.invalidEmail);
        else if (requestingCode && message === 'Email delivery is unavailable') setError(text.emailUnavailable);
        else if (status >= 500) setError(text.serverUnavailable);
        else if (status === 409 && action.kind === 'register') setError(text.registrationConflict);
        else if (status === 400 && message === 'Email verification has expired') return 'expired';
        else if (status === 400 && message === 'The verification code is invalid or expired') setError(text.invalidCode);
        else if (status === 400 && message === 'Password must be between 8 and 128 characters') setError(text.passwordLength);
        else setError(text.failed);
      } else {
        setError(action.kind === 'apple' || action.kind === 'requestCode' || action.kind === 'recover'
          ? text.serverUnavailable : text.failed);
      }
      return false;
    } finally {
      foreground.current = false;
      retryReconnect.current?.();
      setBusy(false);
    }
  }

  const profileUserId = profile?.user.userId;
  const withBudgetSession = useCallback(async function withBudgetSession<T>(
    userId: string,
    work: (headers: Record<string, string>) => Promise<T>,
  ): Promise<T> {
    if (profileUserId !== userId) throw new Error('Budget profile has changed');
    if (foreground.current) throw new BudgetSessionBusyError();
    const revision = generation.current;

    return enqueueSession(async () => {
      if (revision !== generation.current) throw new Error('Budget profile has changed');
      sessionActive.current = true;

      try {
        await sessionWork.current;
        if (revision !== generation.current) throw new Error('Budget profile has changed');
        const headers = await openBudgetSession(userId);
        setNeedsSignIn(false);
        return await work(headers);
      } catch (error) {
        if (error instanceof ApiError && error.status === 410 && error.path === '/api/auth/mobile/restore') {
          eraseLocal(await profileDatabaseName(userId));
        }
        if (error instanceof ApiError && error.status === 401) {
          setNeedsSignIn(true);
        }
        throw error;
      } finally {
        sessionActive.current = false;
        retryReconnect.current?.();
        if (pendingCheck.current !== null && !foreground.current) {
          const notified = pendingCheck.current;
          pendingCheck.current = null;
          void verifyConsent.current(notified);
        }
      }
    });
  }, [enqueueSession, profileUserId, eraseLocal]);

  async function signOut(appleRevoked = false) {
    if (foreground.current) return;
    foreground.current = true;
    const revision = generation.current;
    setBusy(true);
    setError(null);
    try {
      await enqueueSession.settled();
      if (revision !== generation.current) return;
      generation.current += 1;
      await lockLocalProfile();
      await releaseSettings();
      setRevoked(appleRevoked);
      clearAccountProfile();
      setProfile(null);
      setReauth(false);
      setNeedsSignIn(false);
      // Do not block local sign-out on network requests. Serialize cookie changes with the next login.
      sessionWork.current = sessionWork.current.then(async () => {
        const state = await getNetworkStateAsync();
        if (state.isConnected === false || state.isInternetReachable === false) return;
        await Promise.allSettled([flushPendingRevocations(), closeServerSession()]);
      }).catch(() => undefined);
    } catch {
      setError(text.failed);
    } finally {
      foreground.current = false;
      retryReconnect.current?.();
      setBusy(false);
    }
  }

  useEffect(() => {
    verifyConsent.current = async (notified) => {
      if (!profile || Platform.OS !== 'ios') return false;
      if (foreground.current || sessionActive.current) {
        pendingCheck.current = pendingCheck.current || notified;
        return false;
      }
      const revision = generation.current;
      try {
        const local = await readLocalProfile();
        if (local?.user.userId !== profile.user.userId || !await consentRevoked(local, notified)) return false;
        if (revision !== generation.current) return false;
        if (foreground.current || sessionActive.current) pendingCheck.current = true;
        else await signOut(true);
        return true;
      } catch { return false; }
    };
  });
  useEffect(() => {
    if (!profileUserId) { pendingCheck.current = null; return; }
    return observeConsent(() => { void verifyConsent.current(true); });
  }, [profileUserId]);
  useEffect(() => {
    if (!busy && (pendingCheck.current !== null || needsSignIn)) {
      const notified = pendingCheck.current ?? false;
      pendingCheck.current = null;
      void verifyConsent.current(notified);
    }
  }, [busy, needsSignIn]);

  const auth: Auth = {
    blockedUntil, eraseLocal: () => { if (profile) eraseLocal(profile.databaseName); },
    pandaIndex,
    cyclePanda: () => setPandaIndex((index) => (index + 1) % LOGIN_PANDAS.length),
    text, user: profile?.user ?? null, databaseName: profile?.databaseName ?? null, error, busy, needsSignIn,
    signOut: () => void signOut(),
    withBudgetSession,
    reauthenticate: () => { setError(null); setReauth(true); },
  };

  return (
    <Context.Provider value={auth}>
      {boot === 'ready' && profile && !reauth && !needsSignIn
        ? children
        : deleted && boot === 'ready' && !profile ? <DeletedScreen onDone={() => setDeleted(false)} />
        : boot !== 'loading' && <AuthScreen
            revoked={revoked}
            boot={boot}
            retry={() => { setErasing(null); setBoot('loading'); void loadProfile(); }}
            fixedUsername={reauth || needsSignIn ? profile?.user.username : undefined}
            cancel={needsSignIn ? auth.signOut : reauth ? () => { setError(null); setReauth(false); } : undefined}
            submit={submit}
            clearError={() => setError(null)}
          />}
    </Context.Provider>
  );
}

function DeletedScreen({ onDone }: { onDone: () => void }) {
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const { width, height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const scale = Math.max(width / SPLASH_FRAME.width, height / SPLASH_FRAME.height);
  const frame = getPandaFrame(0);
  const titleHeight = (height - SPLASH_FRAME.height * scale) / 2 + frame.y * scale - top;
  return (
    <ScreenBackground>
      <SafeAreaView style={styles.screen}>
        <View style={[styles.content, { flex: 1 }]}>
          <View style={[styles.form, { flex: 1 }]}>
            <View style={[styles.hero, { flex: 1, marginBottom: 0 }]}>
              <View style={[styles.titleSlot, { minHeight: Math.max(0, titleHeight) }]}>
                <View style={styles.titleBand}>
                  <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
                    {translations.security.deletedTitle}
                  </Text>
                </View>
              </View>
              <Image accessible={false} contentFit="contain"
                source={require('../../assets/images/panda-account-deleted.png')}
                style={{ width: frame.width * scale, height: frame.height * scale, flexShrink: 1 }} />
            </View>
            <AppButton nativeGlass variant="primary" title={translations.common.ok} onPress={onDone} />
          </View>
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}

function AuthScreen({ revoked, boot, retry, fixedUsername, cancel, submit, clearError }: {
  revoked: boolean;
  boot: 'failed' | 'ready';
  retry: () => void;
  fixedUsername?: string;
  cancel?: () => void;
  submit: (action: AuthAction) => Promise<AuthResult>;
  clearError: () => void;
}) {
  const { text, busy, error, pandaIndex, cyclePanda, blockedUntil, needsSignIn } = useBudgetAuth();
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const dark = useColorScheme() === 'dark';
  const { width, height } = useWindowDimensions();
  const { top: safeTop } = useSafeAreaInsets();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // Match the centered cover transform used by AnimatedSplashOverlay.
  const splashScale = Math.max(width / SPLASH_FRAME.width, height / SPLASH_FRAME.height);
  const pandaFrame = getPandaFrame(pandaIndex);
  const pandaTop = (height - SPLASH_FRAME.height * splashScale) / 2 + pandaFrame.y * splashScale;
  const pandaStyle = {
    width: pandaFrame.width * splashScale,
    height: pandaFrame.height * splashScale,
    transform: [{ translateX: (pandaFrame.x + pandaFrame.width / 2 - SPLASH_FRAME.width / 2) * splashScale }],
  };
  const color = colors.textPrimary;
  const apple = useAppleAvailable();
  const [screen, setScreen] = useState<'appleName' | 'appleLink' | 'login' | 'email' | 'code' | 'details'>('login');
  const security = translations.security;
  const [reset, setReset] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [verificationExpired, setVerificationExpired] = useState(false);
  const [identifier, setIdentifier] = useState(fixedUsername ?? '');
  const [email, setEmail] = useState('');
  const [sendDeadlines, setSendDeadlines] = useState<Record<string, number>>({});
  const [clock, setClock] = useState(Date.now);
  const wait = Math.max(0, Math.ceil((blockedUntil - clock) / 1000));
  useEffect(() => {
    if (!blockedUntil) return;
    const tick = setInterval(() => { setClock(Date.now()); if (Date.now() >= blockedUntil) clearInterval(tick); }, 250);
    return () => clearInterval(tick);
  }, [blockedUntil]);
  const emailKey = email.trim().toLowerCase();
  const sendDeadline = sendDeadlines[emailKey] ?? 0;
  const secondsLeft = Math.max(0, Math.ceil((sendDeadline - clock) / 1000));
  const countdown = secondsLeft > 0
    ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`
    : undefined;

  useEffect(() => {
    if (sendDeadline <= Date.now()) return;
    const timer = setInterval(() => setClock(Date.now()), 250);
    const stop = setTimeout(() => {
      clearInterval(timer);
      setClock(Date.now());
    }, sendDeadline - Date.now());
    return () => { clearInterval(timer); clearTimeout(stop); };
  }, [sendDeadline]);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [sendingCode, setSendingCode] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');

  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
  }, [boot]);

  function open(next: typeof screen) {
    clearError();
    Keyboard.dismiss();
    scroll.current?.scrollTo({ y: 0, animated: false });
    setScreen(next);
  }

  async function sendCode() {
    if (busy || sendDeadline > Date.now()) return;
    Keyboard.dismiss();
    setSendingCode(true);
    try {
      const result = await submit(reset ? { kind: 'recover', step: 'code', body: { email: email.trim() } } : { kind: 'requestCode', email: email.trim() });
      if (typeof result === 'string') {
        const now = Date.now();
        setClock(now);
        setSendDeadlines((previous) => ({
          ...Object.fromEntries(Object.entries(previous).filter(([, deadline]) => deadline > now)),
          [emailKey]: now + REGISTRATION_CODE_COOLDOWN_MS,
        }));
        setVerificationExpired(false);
        setChallengeId(result);
        setVerificationToken(null);
        setCode('');
        open('code');
      }
    } finally {
      setSendingCode(false);
    }
  }

  async function verify() {
    if (verificationToken) {
      open('details');
      return;
    }
    if (!challengeId) return;
    Keyboard.dismiss();
    const result = await submit(reset ? { kind: 'recover', step: 'verify', body: { id: challengeId, code } } : { kind: 'verifyCode', email: email.trim(), challengeId, code });
    if (typeof result === 'string') {
      setVerificationToken(result);
      open('details');
    }
  }

  function goBack() {
    if (screen === 'details') open('code');
    else if (screen === 'code') open('email');
    else goBackToLogin();
  }

  async function finishRegistration() {
    if (!verificationToken) return;
    Keyboard.dismiss();
    if (reset && challengeId) {
      const ok = await submit({ kind: 'recover', step: 'finish', body: {
        id: challengeId, token: verificationToken, password, confirmation,
      } });
      if (ok === 'expired') {
        setVerificationExpired(true); setVerificationToken(null); setChallengeId(null); setCode(''); open('email');
      } else if (ok === true) {
        setIdentifier(fixedUsername ?? email.trim());
        goBackToLogin();
        setRecovered(true);
      }
      return;
    }
    const result = await submit({ kind: 'register', username: username.trim(), password,
      email: email.trim(), verificationToken, passwordConfirm: confirmation });
    if (result === 'expired') {
      setVerificationExpired(true);
      setVerificationToken(null);
      setChallengeId(null);
      setCode('');
      open('email');
    } else if (result === true) {
      setIdentifier(email.trim());
      goBackToLogin();
      setRegistered(true);
    }
  }

  function forgotPassword() {
    setReset(true);
    setRegistered(false);
    setRecovered(false);
    setPassword('');
    setEmail(identifier.includes('@') ? identifier : '');
    open('email');
  }

  function goBackToLogin() {
    setReset(false);
    setVerificationExpired(false);
    setEmail('');
    setChallengeId(null);
    setVerificationToken(null);
    setCode('');
    setUsername('');
    setPassword('');
    setConfirmation('');
    open('login');
  }

  const passwordLength = Array.from(password).length;
  const invalidPasswordLength = password !== '' && (passwordLength < 8 || passwordLength > 128);
  const passwordError = error === security.commonPassword || error === security.breached ||
    error === security.different || error === text.passwordLength;
  const loginError = error === text.invalidLogin || error === text.credentials;
  const showNameConflict = error === text.registrationConflict &&
    (screen === 'appleName' || (screen === 'details' && !reset));
  function editUsername(value: string) {
    if (showNameConflict || error === security.invalidName) clearError();
    setUsername(value);
  }
  const nameHint = (
    <InfoMessage tone={showNameConflict ? 'error' : 'info'} reserve={[text.usernameVisibility, text.registrationConflict]}>
      {showNameConflict ? text.registrationConflict : text.usernameVisibility}
    </InfoMessage>
  );
  const credentialsLabel = fixedUsername === undefined ? text.loginIdentifier : text.username;
  const registrationTitle = screen === 'appleLink' ? text.linkApple : screen === 'appleName' ? text.finishRegistration : screen === 'email' ? (reset ? security.reset : text.register)
    : screen === 'code' ? text.verifyEmail : reset ? security.newPassword : text.finishRegistration;

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.screen}>
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={scroll}
            contentContainerStyle={styles.content}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.form}>
              <View style={styles.hero}>
                <View style={[styles.titleSlot, { minHeight: Math.max(0, pandaTop - safeTop) }]}>
                  <View style={styles.titleBand}>
                    {screen === 'login' ? (
                      <Pressable accessibilityRole="button" accessibilityLabel="Family Budget"
                        accessibilityHint={text.changePanda} disabled={busy}
                        onPress={cyclePanda}
                        style={({ pressed }) => [styles.wordmark, pressed && styles.wordmarkPressed]}>
                        <Image accessible={false} contentFit="contain"
                          source={dark ? require('../../assets/images/login-wordmark-dark.png') : require('../../assets/images/login-wordmark.png')}
                          style={StyleSheet.absoluteFill} />
                      </Pressable>
                    ) : (
                      <Text accessibilityRole="header" style={[styles.title, { color }]}>{registrationTitle}</Text>
                    )}
                  </View>
                </View>
                {screen === 'login' ? (
                  <Image accessible={false} contentFit="contain"
                    source={LOGIN_PANDAS[pandaIndex][dark ? 'dark' : 'light']}
                    style={pandaStyle} />
                ) : (
                  <View style={{ height: pandaStyle.height }} />
                )}
              </View>
              {boot === 'failed' ? (
                <>
                  <InfoMessage tone="error">{text.storageError}</InfoMessage>
                  <AppButton nativeGlass variant="primary" title={text.retry} onPress={retry} />
                </>
              ) : Platform.OS === 'web' ? <Text style={{ color }}>{text.web}</Text> : (
                <>
                  {screen === 'login' && (
                    <>
                      <AccountInput accessibilityLabel={credentialsLabel} placeholder={credentialsLabel}
                        placeholderTextColor={colors.textSecondary}
                        autoComplete="username" keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
                        editable={!busy && fixedUsername === undefined} value={identifier} locked={fixedUsername !== undefined}
                        invalid={loginError} onChangeText={value => { if (loginError) clearError(); setIdentifier(value); }} />
                      <PasswordField label={text.password} current disabled={busy} value={password}
                        invalid={loginError} change={value => { if (loginError) clearError(); setPassword(value); }} />
                    </>
                  )}
                  {screen === 'email' && (
                    <AccountInput accessibilityLabel={text.email} invalid={error === text.invalidEmail} placeholder={text.email} placeholderTextColor={colors.textSecondary}
                      keyboardType="email-address" {...(Platform.OS === "ios" ? { textContentType: "emailAddress" as const } : { autoComplete: "email" as const })} autoCapitalize="none" autoCorrect={false}
                      editable={!busy} value={email} onChangeText={(value) => {
                        if (value.trim().toLowerCase() !== email.trim().toLowerCase()) {
                          setChallengeId(null);
                          setVerificationToken(null);
                          setCode('');
                        }
                        clearError();
                        setEmail(value);
                      }} />
                  )}
                  {screen === 'code' && (
                    <>
                      <AccountInput accessibilityLabel={text.email} value={email.trim()} editable={false} locked />
                      <AccountInput accessibilityLabel={text.verificationCode} placeholder={text.verificationCode}
                        placeholderTextColor={colors.textSecondary} autoComplete="one-time-code" keyboardType="number-pad"
                        locked={!!verificationToken} invalid={error === text.invalidCode} editable={!busy && !verificationToken} value={code}
                        onChangeText={value => {
                          if (error === text.invalidCode) clearError();
                          setCode(value.replace(/[^0-9]/g, '').slice(0, 6));
                        }} />
                    </>
                  )}
                  {screen === 'appleName' && <>
                    <AccountInput invalid={showNameConflict || error === security.invalidName} accessibilityLabel={text.username} placeholder={text.username} placeholderTextColor={colors.textSecondary}
                      textContentType="nickname" autoCapitalize="none" autoCorrect={false} editable={!busy} value={username} onChangeText={editUsername} />
                    {nameHint}
                  </>}
                  {screen === 'appleLink' && <>
                    <InfoMessage>{text.applePassword}</InfoMessage>
                    <PasswordField label={text.password} value={password} invalid={loginError}
                      change={value => { if (loginError) clearError(); setPassword(value); }} disabled={busy} current />
                  </>}
                  {screen === 'details' && (
                    <>
                      {!reset && <><AccountInput invalid={showNameConflict || error === security.invalidName} accessibilityLabel={text.username} placeholder={text.username} placeholderTextColor={colors.textSecondary}
                        textContentType="nickname" autoCapitalize="none" autoCorrect={false} editable={!busy} value={username} onChangeText={editUsername} />
                      {nameHint}</>}
                      <AccountInput accessibilityLabel={text.email} readOnly autoComplete="username"
                        keyboardType="email-address" autoCorrect={false} autoCapitalize="none"
                        value={email.trim()} />
                      <PasswordField invalid={invalidPasswordLength || passwordError} label={reset ? security.newPassword : text.password}
                        value={password} disabled={busy} change={value => {
                          if (passwordError || error === text.mismatch) clearError();
                          setPassword(value);
                        }} />
                      <Strength password={password} />
                      <PasswordField invalid={!!confirmation && password !== confirmation} label={text.confirm} value={confirmation} disabled={busy}
                        change={value => { if (error === text.mismatch) clearError(); setConfirmation(value); }} />
                      {error !== text.mismatch && !!confirmation && password !== confirmation && <Text style={{ color: colors.danger }}>{text.mismatch}</Text>}
                      {invalidPasswordLength && <Text style={{ color: colors.danger }}>{text.passwordLength}</Text>}
                    </>
                  )}
                  {screen === 'email' && verificationExpired && !error && (
                    <InfoMessage tone="error">{text.verificationExpired}</InfoMessage>
                  )}
                  {screen === 'login' && recovered && <InfoMessage tone="success">{security.changed}</InfoMessage>}
                  {screen === 'login' && registered && <InfoMessage tone="success">{text.registered}</InfoMessage>}
                  {error && !showNameConflict && (error === text.invalidEmail || error === text.mismatch || error === text.passwordLength
                    ? <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</Text>
                    : <InfoMessage tone={error === text.offline ? 'info' : 'error'}>{error}</InfoMessage>)}
                  {screen === 'login' && (
                    <>
                      <AppButton nativeGlass variant="primary" title={text.signIn} titleSuffix={wait ? Math.floor(wait/60) + ':' + String(wait%60).padStart(2,'0') : undefined} loading={busy}
                        disabled={wait > 0 || !identifier.trim() || !password} onPress={() => {
                          Keyboard.dismiss();
                          scroll.current?.scrollTo({ y: 0, animated: false });
                          const login = identifier.trim();
                          const byEmail = fixedUsername === undefined && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login);
                          setClock(Date.now());
                          void submit({ kind: 'login', identifier: login, password, byEmail });
                        }} />
                      <AppButton nativeGlass title={security.forgot} disabled={busy} onPress={forgotPassword} />
                      {cancel ? <AppButton nativeGlass title={needsSignIn ? text.signOut : text.cancel} onPress={cancel} disabled={busy} /> : (
                        <AppButton nativeGlass title={text.register} disabled={busy} onPress={() => {
                          setRegistered(false);
                          setPassword('');
                          setRecovered(false);
                          open('email');
                        }} />
                      )}
                      {apple && <>
                        <Text style={{ color, textAlign: 'center' }}>{text.orApple}</Text>
                        <AppleButton busy={busy} press={async () => {
                          const step = await submit({ kind: 'apple' });
                          if (step === 'register' || step === 'link') {
                            setUsername(''); setPassword(''); setReset(false);
                            open(step === 'link' ? 'appleLink' : 'appleName');
                          }
                        }} />
                      </>}
                      <Text accessibilityLiveRegion="polite" style={{ color, textAlign: 'center', minHeight: 44 }}>
                        {revoked ? text.appleRevoked : ''}
                      </Text>
                    </>
                  )}
                  {(screen === 'appleLink' || screen === 'appleName') &&
                    <AppButton nativeGlass variant="primary" loading={busy}
                      title={screen === 'appleName' ? text.finishRegistration : text.linkApple}
                      disabled={busy || !(screen === 'appleName' ? username.trim() : password)}
                      onPress={() => void submit({ kind: 'apple', details: screen === 'appleName' ? { username: username.trim() } : { password } })} />}
                  {screen === 'email' && (
                    <AppButton nativeGlass variant="primary" rightIcon="sendCode" title={text.sendCode} titleSuffix={countdown}
                      loading={busy} disabled={!email.trim() || secondsLeft > 0} onPress={() => void sendCode()} />
                  )}
                  {screen === 'code' && (
                    <>
                      <AppButton nativeGlass variant="primary" title={text.verifyCode} loading={busy && !sendingCode}
                        disabled={busy || (!verificationToken && code.length !== 6)} onPress={() => void verify()} />
                      <AppButton nativeGlass rightIcon="sendCode" title={text.resendCode} titleSuffix={countdown} loading={busy && sendingCode}
                        disabled={busy || secondsLeft > 0} onPress={() => void sendCode()} />
                    </>
                  )}
                  {screen === 'details' && (
                    <AppButton nativeGlass variant="primary" title={reset ? translations.common.save : text.register} loading={busy}
                      disabled={(reset ? password !== confirmation : !username.trim()) || !password || invalidPasswordLength || !confirmation}
                      onPress={() => void finishRegistration()} />
                  )}
                  {screen === 'appleLink' &&
                    <AppButton nativeGlass title={security.forgot} disabled={busy} onPress={forgotPassword} />}
                  {screen !== 'login' && (
                    <AppButton nativeGlass title={translations.common.back} disabled={busy} onPress={goBack} />
                  )}
                </>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 24, paddingBottom: 24 },
  form: { width: '100%', maxWidth: 440, gap: 14 },
  hero: { alignItems: 'center', marginBottom: 8 },
  titleSlot: { width: '100%', justifyContent: 'flex-end', paddingTop: 12, paddingBottom: 28 },
  titleBand: { height: 82, justifyContent: 'center', alignItems: 'center' },
  wordmark: { width: '100%', maxWidth: 355, height: '100%' },
  wordmarkPressed: { opacity: 0.86 },
  title: { fontSize: 27, fontWeight: '700', textAlign: 'center' },
});
