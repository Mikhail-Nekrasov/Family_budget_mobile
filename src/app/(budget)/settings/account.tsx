import { InfoMessage } from '@/components/info-message';
import { useManualRefresh } from '@/hooks/use-manual-refresh';
import { usePendingSave } from '@/hooks/use-pending-save';
import { showAlert, wholeWords } from '@/components/show-alert';
import { refreshAccount, useAccountProfile } from '@/api/account-profile';
import { useFocusEffect, useLocalSearchParams, useNavigation, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Keyboard, Platform, Pressable, ScrollView, Switch, Text, useWindowDimensions, View } from 'react-native';
import { deleteIntroLayout } from '@/utils/delete-intro-layout';
import { getPandaFrame, SPLASH_FRAME } from '@/components/login-pandas';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiRequest } from '@/api/api-client';
import { ApiError } from '@/api/api-error';
import { appleCredential } from '@/api/apple';
import { useAppleAvailable } from '@/components/apple-button';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { privacy } from '@/components/budget-privacy';
import { FormHeader } from '@/components/form-header';
import { ActionIcon } from '@/components/icons/action-icon';
import { ThemedGlassView } from '@/components/themed-glass-view';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { AccountPhoto } from '@/components/groups/account-photo';
import { GroupCard } from '@/components/groups/group-card';
import { accountFieldStyle } from '@/utils/account-field';
import { AccountInput, PasswordField, Strength } from '@/components/password-fields';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useOffline } from '@/hooks/use-offline';
import { useThemeColors } from '@/hooks/use-theme-colors';

type Purpose = 'password' | 'email' | 'newEmail' | 'delete';
type Page = 'appleLink' | 'main' | 'devices' | 'lock' | 'deleteIntro' | 'leaveAll' | 'owners' | 'form' | 'code';

function DeleteIntro({ layout }: { layout: ReturnType<typeof deleteIntroLayout> }) {
  const { translations: { security, dataManagement } } = useLanguage();
  const colors = useThemeColors();
  const message = {
    backgroundColor: colors.surface, borderRadius: 16, color: colors.textPrimary,
    textAlign: 'left' as const, padding: layout.padding, flexShrink: 1,
    fontSize: layout.fontSize, lineHeight: layout.lineHeight,
  };
  return <View style={{ flex: 1, paddingHorizontal: 20 }}>
    <View style={{ height: layout.marginTop + layout.imageHeight }} />
    <View style={{ flex: 1, gap: 12, justifyContent: 'center', paddingVertical: 12 }}>
      <Text adjustsFontSizeToFit style={message}>{security.deleteIntro}</Text>
      <Text adjustsFontSizeToFit style={message}>{dataManagement.before}</Text>
    </View>
  </View>;
}

export default function SecurityScreen() {
  // A cancelled deletion starts a clean account flow. Ordinary Back keeps the current step.
  const { cancelledExport } = useLocalSearchParams<{ cancelledExport?: string }>();
  return <AccountFlow key={cancelledExport ?? 'initial'} />;
}

function AccountFlow() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const intro = deleteIntroLayout(width, height, insets.top, insets.bottom, getPandaFrame(0), SPLASH_FRAME);
  const { user, withBudgetSession, signOut, eraseLocal, busy: authBusy } = useBudgetAuth();
  const available = useAppleAvailable();
  const router = useRouter();
  const { groups } = useGroupDirectory();
  const offline = useOffline();
  const c = useThemeColors();
  const { locale, translations: { auth: a, security: s, dataManagement, common } } = useLanguage();
  const profile = useAccountProfile(user?.userId);
  const [page, setPage] = useState<Page>('main');
  const [purpose, setPurpose] = useState<Purpose>('password');
  const [archiveApproved, setArchiveApproved] = useState(false);
  const [password, setPassword] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [email, setEmail] = useState('');
  const [editor, setEditor] = useState<'email' | 'password' | null>(null);
  const [id, setId] = useState('');
  const [code, setCode] = useState('');
  const [proof, setProof] = useState('');
  const operation = usePendingSave(`security:${user?.userId}`);
  const busy = operation.busy || authBusy;
  const [deleting, setDeleting] = useState(false);
  const navigation = useNavigation();
  useEffect(() => {
    if (!deleting) return;
    const drawer = navigation.getParent();
    drawer?.setOptions({ swipeEnabled: false });
    return () => { drawer?.setOptions({ swipeEnabled: true }); };
  }, [deleting, navigation]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 5000);
    return () => clearTimeout(timer);
  }, [saved]);
  const [timeout, setTimeoutValue] = useState(() => privacy?.timeout() ?? -1);
  const [deadline, setDeadline] = useState(0);
  const [time, setTime] = useState(Date.now);
  const wait = Math.max(0, Math.ceil((deadline - time) / 1000));
  const userId = user?.userId;
  const refresh = useCallback(async (force = true) => {
    if (!userId || offline) return;
    try {
      const updated = await refreshAccount(userId, force);
      if (updated.groups.length === 0) {
        setPage(current => current === 'owners' || current === 'leaveAll' ? 'form' : current);
      }
    } catch { setError(a.serverUnavailable); }
  }, [a.serverUnavailable, userId, offline]);
  const { refreshing, indicator } = useManualRefresh();
  async function retryProfile() {
    if (!userId || offline || busy || !indicator.begin()) return;
    try {
      await refreshAccount(userId, true);
      setError('');
    } catch {
      setError(a.serverUnavailable);
    } finally {
      indicator.finish();
    }
  }
  const missing = !profile;
  useFocusEffect(useCallback(() => {
    if (missing || page === 'devices' || page === 'leaveAll') void refresh(false);
  }, [missing, page, refresh]));
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => {
      setTime(Date.now());
      if (Date.now() >= deadline) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [deadline]);

  function home() {
    Keyboard.dismiss(); setSaved(false);
    setEditor(null); setArchiveApproved(false);
    setPage('main'); setError(''); setPassword(''); setNext(''); setConfirmation('');
    setCode(''); setEmail(''); setId(''); setProof('');
  }
  function begin(action: Purpose) {
    setEditor(null); setError(''); setPurpose(action); setArchiveApproved(false);
    setPage(action === 'delete' && profile?.groups.length ? 'owners' : 'form');
  }
  function confirm(title: string, action: () => void) {
    const end = title.indexOf('?') + 1;
    const split = title === s.warning && end > 0 && end < title.length;
    showAlert(split ? title.slice(0, end) : title, split ? title.slice(end).trim() : undefined, [{ text: a.cancel, style: 'cancel' }, { text: common.confirmAction, onPress: action }]);
  }
  async function run(work: (visible: () => boolean) => Promise<void>, sendingCode = false, removal = false) {
    const task = operation.begin();
    if (!task) return;
    setDeleting(removal);
    Keyboard.dismiss(); setError(''); setSaved(false);
    try { await work(task.visible); }
    catch (e) {
      if (!task.visible()) return;
      if (e instanceof ApiError && e.message === 'GROUPS') {
        home();
        await refresh();
        if (task.visible()) setPage('owners');
        return;
      }
      if (e instanceof ApiError && purpose === 'password' &&
          ['COMMON_PASSWORD', 'BREACHED_PASSWORD', 'REUSED_PASSWORD', 'MISMATCH',
            'Password must be between 8 and 128 characters'].includes(e.message)) {
        setPage('form'); setNext(''); setConfirmation(''); setId(''); setProof(''); setCode('');
      }
      if (e instanceof ApiError && e.status === 503 && e.message === 'Email delivery is unavailable') {
        setError((purpose === 'email' && profile?.apple) || purpose === 'newEmail' || (purpose === 'email' && page === 'code' && !sendingCode)
          ? s.newEmailUnavailable : a.emailUnavailable);
        return;
      }
      const errors: Record<string, string> = {
        APPLE_UNAVAILABLE: a.appleUnavailable, EMAIL_STATUS_UNKNOWN: a.deliveryUnknown,
        APPLE_INVALID: a.retryApple, APPLE_CONFLICT: a.appleConflict,
        COMMON_PASSWORD: s.commonPassword, BREACHED_PASSWORD: s.breached, WRONG_PASSWORD: a.wrongPassword,
        REUSED_PASSWORD: s.different, INVALID_CODE: a.invalidCode, EMAIL_USED: a.emailUsed,
        EMAIL_REQUIRED: s.needEmail, 'Enter a valid email address': a.invalidEmail,
      };
      setError(e instanceof ApiError ? e.status === 429 ? s.wait : errors[e.message] ?? (e.status >= 500 ? a.serverUnavailable : a.failed) : a.serverUnavailable);
    } finally { setDeleting(false); task.finish(); }
  }
  function post(path: string, data: object) {
    if (!userId) throw new Error();
    return withBudgetSession(userId, headers => apiRequest('/api/auth/security/' + path,
      { method: 'POST', headers, body: JSON.stringify(data) }));
  }
  function manageApple(action: 'link' | 'unlink' | 'delete' | 'password') {
    if (!userId) return;
    void run(async visible => {
      const completed = await withBudgetSession(userId, async headers => {
        const credentials = await appleCredential(headers);
        if (!credentials) return false;
        const fields = action === 'password' ? { password: next, confirmation }
          : action === 'link' ? { password } : action === 'delete' ? { archive: archiveApproved } : {};
        await apiRequest('/api/auth/apple/manage', {
          method: 'POST', headers, body: JSON.stringify({ ...credentials, action, ...fields }),
        });
        return true;
      });
      if (!completed) return;
      if (action === 'delete') { eraseLocal(); return; }
      if (visible()) home();
      await refresh();
    }, false, action === 'delete');
  }
  function challenge(value: unknown) {
    if (typeof value !== 'string') throw new Error();
    setId(value); setCode(''); setProof(''); setPage('code');
    setTime(Date.now()); setDeadline(Date.now() + 60000);
  }
  function deleteLegacy() {
    confirm(s.warning, () => void run(async () => {
      await post('delete-legacy', { password, archive: archiveApproved });
      eraseLocal();
    }, false, true));
  }
  function send() {
    if (purpose === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(a.invalidEmail);
      return;
    }
    void run(async visible => {
      if (appleEmail) {
        if (!userId) return;
        const target = email.trim();
        const result = await withBudgetSession(userId, async headers => {
          const credentials = await appleCredential(headers);
          if (!credentials) return null;
          return apiRequest('/api/auth/apple/email', {
            method: 'POST', headers, body: JSON.stringify({ ...credentials, email: target }),
          });
        });
        if (result === null || !visible()) return;
        challenge(result);
        setEmail(target);
        setPurpose('newEmail');
        return;
      }
      const result = await post('code', {
        purpose, password, email: email.trim(), id: id || undefined,
        newPassword: purpose === 'password' ? next : undefined,
      });
      if (visible()) challenge(result);
    }, true);
  }
  function verify() {
    void run(async visible => {
      const token = proof || await post('verify', { purpose, id, code });
      if (typeof token !== 'string') throw new Error();
      if (purpose === 'email' && !visible()) return;
      if (purpose === 'email') { setPurpose('newEmail'); challenge(token); return; }
      if (visible()) setProof(token);
      await post('finish', { purpose, id, token, password: next, confirmation, archive: purpose === 'delete' && archiveApproved });
      if (purpose === 'delete') { eraseLocal(); return; }
      if (visible()) { home(); setSaved(true); }
      await refresh();
    }, false, purpose === 'delete');
  }
  function revokeOthers() {
    confirm(s.others + '?', () => void run(async () => {
      await post('revoke', { id: 'all' }); await refresh();
    }));
  }
  function configure(seconds: number) {
    void run(async () => {
      if (await privacy?.configure(seconds, s.unlock)) setTimeoutValue(seconds);
      else setError(a.failed);
    });
  }

  const display = (date: string) => new Date(date).toLocaleString(locale);
  const color = c.textPrimary;
  const card = { backgroundColor: c.surface, padding: 15, borderRadius: 16, color, fontSize: 16 };
  const creation = !!profile?.appleOnly && purpose === 'password';
  const appleEmail = !!profile?.apple && purpose === 'email';
  const appleDelete = !!profile?.apple && purpose === 'delete';
  const blocked = profile?.appleOnly || !profile?.email || profile.email.endsWith('@privaterelay.appleid.com');
  // Keep the destination out of the native password AutoFill group on iOS.
  const separateInputs = Platform.OS === 'ios' && purpose === 'email' && !appleEmail;
  const labels = { password: profile?.appleOnly ? a.createPassword : s.changePassword, email: s.changeEmail, newEmail: s.newEmail, delete: s.remove };
  const title = page === 'appleLink' ? a.linkApple : page === 'main' ? s.account : page === 'devices' ? s.devices : page === 'lock' ? s.lock
    : page === 'leaveAll' ? s.leaveAll : page === 'deleteIntro' ? s.remove
    : page === 'code' ? a.verifyEmail : labels[purpose];
  const disabled = busy || offline;
  const previous = page === 'main' ? () => router.back() : page === 'leaveAll' ? () => setPage('owners')
    : page === 'owners' ? () => setPage('deleteIntro') : home;
  function back() {
    if (deleting) return;
    operation.detach();
    if (page === 'code' && purpose !== 'delete') {
      Keyboard.dismiss();
      setError(''); setProof(''); setCode(''); setId(''); setEditor(null);
      // The old address challenge has already been consumed at this point.
      if (purpose === 'newEmail') setPurpose('email');
      setPage('form');
      return;
    }
    if (purpose === 'delete' && (page === 'code' || page === 'form')) {
      Keyboard.dismiss();
      setError(''); setProof(''); setCode(''); setId(''); setPassword('');
      if (page === 'code') setPage('form');
      else {
        setArchiveApproved(false);
        setPage(profile?.groups.length ? 'owners' : 'deleteIntro');
      }
      return;
    }
    previous();
  }
  usePreventRemove(deleting || page !== 'main', back);
  const length = Array.from(next).length;
  const emailError = error === a.invalidEmail || error === a.emailUsed;
  const invalid = purpose === 'password' && (length < 8 || length > 128 || next !== confirmation || next === password);
  return <ScreenBackground>
    <FormHeader title={title} disabled={deleting} onBack={back}
      right={page === 'main' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={s.remove} disabled={disabled || !profile}
          onPress={() => { setError(''); setPage('deleteIntro'); }}
          style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, overflow: 'hidden',
            alignItems: 'center', justifyContent: 'center', opacity: disabled || !profile ? 0.4 : pressed ? 0.65 : 1 })}>
          <ThemedGlassView pointerEvents="none" glassEffectStyle="regular"
            style={{ position: 'absolute', width: 44, height: 44, borderRadius: 22 }} />
          <ActionIcon name="delete" color={c.danger} size={24} />
        </Pressable>
      ) : null} />
    <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
      <Image source={require('../../../../assets/images/panda-delete-intro.png')} resizeMode="contain" fadeDuration={0}
        accessible={false} pointerEvents="none" style={{
          position: 'absolute', top: 0, alignSelf: 'center', opacity: page === 'deleteIntro' ? 1 : 0,
          marginTop: intro.marginTop, width: intro.imageWidth, height: intro.imageHeight,
        }} />
      {page === 'deleteIntro' ? (
        <DeleteIntro layout={intro} />
      ) : <ScrollView key={page} style={{ flex: 1 }} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, gap: 12 }}>
        {page === 'main' && <>
          <View style={{ alignItems: 'center', gap: 20, marginBottom: 8 }}><AccountPhoto disabled={busy} />
            <Text style={{ color, fontWeight: '600', fontSize: 20 }}>{user?.username}</Text></View>
          <Text style={card}>{profile?.email ?? (profile ? s.needEmail : '—')}</Text>
          {(['password','email'] as const).map(item =>
            <AppButton key={item} nativeGlass rightIcon={item === 'password' ? 'key' : 'envelope'} title={labels[item]} disabled={disabled || !profile?.email || (!available && (item === 'email' ? profile.apple : profile.appleOnly))} onPress={() => begin(item)} />)}
          {available && profile && <AppButton nativeGlass rightIcon={profile.apple ? 'unlinkApple' : 'linkApple'} title={profile.apple ? a.unlinkApple : a.linkApple}
            disabled={disabled || !profile.email || (profile.apple && blocked)}
            onPress={() => profile.apple ? confirm(a.unlinkQuestion, () => manageApple('unlink')) : setPage('appleLink')} />}
          {profile?.apple && blocked && <InfoMessage>{a.unlinkHint}</InfoMessage>}
          <AppButton nativeGlass rightIcon="devices" title={s.devices} disabled={disabled || !profile} onPress={() => setPage('devices')} />
          {privacy && <AppButton nativeGlass rightIcon="appLock" disabled={busy} title={s.lock} onPress={() => setPage('lock')} />}
          <AppButton nativeGlass rightIcon="dataManagement" disabled={busy || !user} title={dataManagement.title}
            onPress={() => router.push('/settings/data')} />
          <AppButton nativeGlass rightIcon="logout" title={a.signOut} onPress={signOut} disabled={busy} />
          {(refreshing || (!profile && !!error)) && (
            <AppButton nativeGlass title={a.retry} rightIcon="refreshClockwise" spinIcon
              disabled={disabled || !userId} loading={refreshing} onPress={() => void retryProfile()} />
          )}
        </>}
        {page === 'devices' && <>
          {profile?.devices.map(d => <View key={d.id} style={{ gap: 6 }}>
            <Text style={card}>{d.name}{d.current ? ' · ' + s.thisDevice : ''}{'\n'}{display(d.lastSeen)}</Text>
          </View>)}
        </>}
        {page === 'lock' && <>
          <View style={{ backgroundColor: c.surface, padding: 15, borderRadius: 16,
            flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ color, fontSize: 16, flex: 1 }}>{s.faceOnLaunch}</Text>
            <Switch accessibilityLabel={s.faceOnLaunch} value={timeout >= 0} disabled={busy} onValueChange={v => configure(v ? 0 : -1)} />
          </View>
          {timeout >= 0 && <Text style={{ color, fontWeight: '600' }}>{s.lockAfter}</Text>}
          {timeout >= 0 && [0,60,300,900].map(seconds =>
            <AppButton key={seconds} nativeGlass variant={timeout === seconds ? 'primary' : 'default'}
              title={seconds ? seconds / 60 + ' ' + s.minutes : s.now} disabled={busy} onPress={() => configure(seconds)} />)}
        </>}
        {page === 'leaveAll' && profile?.groups.map(group => {
          const details = groups.find(item => item.id === group.id);
          return <View key={group.id} style={{ opacity: disabled ? 0.45 : 1 }}>
            <GroupCard name={group.name} iconKey={details?.iconKey} iconColor={details?.iconColor}
              members={details?.members ?? []}
              onPress={disabled ? undefined : () => router.push({ pathname: '/settings/assign-owner',
                params: { groupId: String(group.id), name: group.name } })} />
          </View>;
        })}
        {page === 'owners' && <>
          <Text style={[card, { textAlign: 'left' }]}>{s.transfer}</Text>
          <AppButton nativeGlass title={s.leaveAll} disabled={disabled} onPress={() => setPage('leaveAll')} />
          <AppButton nativeGlass title={s.archive} disabled={disabled} onPress={() => { setArchiveApproved(true); setPage('form'); }} />
        </>}
        {page === 'appleLink' && <>
          <InfoMessage>{a.applePassword}</InfoMessage>
          <PasswordField label={s.current} value={password} invalid={error === a.wrongPassword}
              change={value => { if (error === a.wrongPassword) setError(''); setPassword(value); }} disabled={busy} current />
          <AppButton nativeGlass variant="primary" loading={busy} rightIcon="linkApple" title={a.linkApple}
            disabled={disabled || !password} onPress={() => manageApple('link')} />
        </>}
        {(page === 'form' || (page === 'code' && purpose === 'password')) && (
          <View style={{ display: page === 'form' ? 'contents' : 'none' }}>
          {purpose === 'delete' && <Text android_hyphenationFrequency="none" style={card}>{wholeWords(s.warning)}</Text>}
          {!!profile?.email && <AccountInput accessibilityLabel={a.email} readOnly autoComplete="username"
            keyboardType="email-address" autoCapitalize="none" autoCorrect={false} value={profile.email} />}
          {purpose === 'email' && (separateInputs && editor !== 'email' ? (
            <Pressable accessibilityRole="button" accessibilityLabel={s.newEmail}
              style={[accountFieldStyle(c, { busy, invalid: emailError }), { justifyContent: 'center' }]}
              accessibilityValue={{ text: email }} disabled={busy} onPress={() => setEditor('email')}>
              <Text numberOfLines={1} style={{ fontSize: 16, color: email ? color : c.textSecondary }}>
                {email || s.newEmail}
              </Text>
            </Pressable>
          ) : (
            <AccountInput invalid={emailError} key="new-email" value={email} accessibilityLabel={s.newEmail}
              placeholder={s.newEmail} placeholderTextColor={c.textSecondary}
              keyboardType="email-address" autoComplete="email" autoFocus={separateInputs}
              autoCapitalize="none" autoCorrect={false} editable={!busy}
              onSubmitEditing={separateInputs ? () => setEditor('password') : undefined}
              onChangeText={value => { if (emailError) setError(''); setEmail(value); }} />
          ))}
          {!creation && !appleDelete && !appleEmail && (
            <PasswordField label={s.current} value={password} invalid={error === a.wrongPassword}
              change={value => { if (error === a.wrongPassword) setError(''); setPassword(value); }} disabled={busy} current
              activate={separateInputs && editor === 'email' ? () => setEditor('password') : undefined}
              autoFocus={separateInputs && editor === 'password'} />
          )}
          {purpose === 'password' && <>
            <PasswordField label={s.newPassword} value={next}
              invalid={length > 128 || (!!next && next === password) || [s.commonPassword, s.breached, s.different].includes(error)}
              change={value => {
                if ([s.commonPassword, s.breached, s.different].includes(error)) setError('');
                setNext(value);
              }} disabled={busy} />
            <Strength password={next} />
            <PasswordField invalid={!!confirmation && confirmation !== next} label={a.confirm} value={confirmation} change={setConfirmation} disabled={busy} />
            {next !== '' && next === password && <Text style={{ color: c.danger }}>{s.different}</Text>}
            {!!confirmation && confirmation !== next && <Text style={{ color: c.danger }}>{a.mismatch}</Text>}
            {length > 128 && <Text style={{ color: c.danger }}>{a.passwordLength}</Text>}
          </>}
          {appleDelete ? (
            <AppButton nativeGlass variant="destructive" rightIcon="delete" title={s.remove} loading={busy}
              disabled={disabled || !available} onPress={() => confirm(s.warning, () => manageApple('delete'))} />
          ) : creation ? (
            <AppButton nativeGlass variant="primary" title={a.createPassword} loading={busy}
              disabled={disabled || invalid || !available} onPress={() => manageApple('password')} />
          ) : purpose === 'delete' && profile?.email === null ? (
            <AppButton nativeGlass variant="destructive" rightIcon="delete" loading={busy} title={s.remove}
              disabled={disabled || !password} onPress={deleteLegacy} />
          ) : (
            <AppButton nativeGlass variant="primary" loading={busy} rightIcon="sendCode" title={a.sendCode}
            disabled={disabled || (appleEmail ? !available : !password) || invalid || (purpose === 'email' && !email.trim())} onPress={send} />
          )}
          </View>
        )}
        {page === 'code' && <>
          <Text style={card}>{purpose === 'newEmail' ? email : profile?.email}</Text>
          <AccountInput accessibilityLabel={a.verificationCode} invalid={error === a.invalidCode} locked={!!proof}
            placeholder={a.verificationCode} placeholderTextColor={c.textSecondary} autoComplete="one-time-code"
            keyboardType="number-pad" value={code} editable={!busy && !proof}
            onChangeText={value => {
              if (error === a.invalidCode) setError('');
              setCode(value.replace(/\D/g, '').slice(0, 6));
            }} />
          <AppButton nativeGlass rightIcon={purpose === 'delete' ? 'delete' : undefined} variant={purpose === 'delete' ? 'destructive' : 'primary'} loading={busy}
            title={purpose === 'delete' ? s.remove : purpose === 'email' ? a.verifyCode : common.save}
            disabled={disabled || code.length !== 6} onPress={() => purpose === 'delete' ? confirm(s.warning,verify) : verify()} />
          <AppButton nativeGlass rightIcon="sendCode" title={a.resendCode} titleSuffix={wait ? String(wait) : undefined}
            disabled={disabled || wait > 0} onPress={send} />
        </>}
        {page === 'main' && saved && !error && <InfoMessage tone="success">{s.saved}</InfoMessage>}
        {!!error && (error === a.invalidEmail || error === a.mismatch || error === a.passwordLength || error === s.different
          ? <Text accessibilityLiveRegion="polite" style={{ color: c.danger }}>{error}</Text>
          : <InfoMessage tone={offline && error === a.serverUnavailable ? 'info' : 'error'}>{error}</InfoMessage>)}
      </ScrollView>}
      {page !== 'main' && <View style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 12 }}>
        {page === 'deleteIntro' && <>
          <AppButton nativeGlass compact={intro.tiny} rightIcon="dataExport" title={dataManagement.exportData} disabled={busy || !user}
            onPress={() => router.push({ pathname: '/settings/data', params: { mode: 'export' } })} />
          <AppButton nativeGlass compact={intro.tiny} variant="destructive" rightIcon="delete" title={s.remove}
            disabled={disabled || !profile} onPress={() => begin('delete')} />
        </>}
        {page === 'devices' && <AppButton nativeGlass rightIcon="logoutDevices" title={s.others} disabled={disabled} onPress={revokeOthers} />}
        <AppButton nativeGlass compact={page === 'deleteIntro' && intro.tiny} rightIcon="cancel" title={a.cancel} disabled={busy} onPress={home} />
      </View>}
    </SafeAreaView>
  </ScreenBackground>;
}
