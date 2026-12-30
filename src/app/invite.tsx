import { InfoMessage } from '@/components/info-message';
import { useManualRefresh } from '@/hooks/use-manual-refresh';
import { usePendingSave } from '@/hooks/use-pending-save';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { PREVIEW_DELAY_MS } from '@/services/group-display';
import { ApiError } from '@/api/api-error';
import { openInviteLink, type LinkPreview } from '@/api/api-groups';
import { GroupInviteCard } from '@/components/groups/group-card';
import { FormHeader } from '@/components/form-header';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useOffline } from '@/hooks/use-offline';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function IncomingInvite() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { user } = useBudgetAuth();
  const code = typeof token === 'string' ? token : '';
  return <Invitation key={code + ':' + user?.userId} token={code} />;
}

function Invitation({ token }: { token: string }) {
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const uid = user?.userId;
  const { translations } = useLanguage();
  const labels = translations.groups;
  const copy = labels.inviteLinks;
  const colors = useThemeColors();
  const offline = useOffline();
  const router = useRouter();
  const { previews } = useGroupDirectory();
  const [cached, setCached] = useState<LinkPreview>();
  const [slow, setSlow] = useState(false);
  const [preview, setPreview] = useState<LinkPreview>();
  const { refreshing, indicator } = useManualRefresh();
  const [requestError, setError] = useState<'' | 'invalid' | 'loadError' | 'joinError' | 'pending'>('');
  const [attempt, retry] = useState(0);
  const operation = usePendingSave(`join:${uid}:${preview?.groupId}`);
  const busy = operation.busy;
  const pending = useRef(false);
  const leave = () => { operation.detach(); router.dismissTo('/groups'); };

  const validToken = /^[\w-]{43}$/.test(token);
  const error = !validToken ? copy.invalid :
    !uid || needsSignIn || offline ? copy.loadError :
    requestError === 'pending' ? labels.invitePending : requestError ? copy[requestError] : '';
  const canRetry = error === copy.loadError || error === copy.joinError;

  useEffect(() => {
    if (offline || !uid || needsSignIn) indicator.finish();
  }, [offline, uid, needsSignIn, indicator]);

  function reload() {
    if (!uid || needsSignIn || offline || !indicator.begin()) return;
    setSlow(false);
    setCached(undefined);
    setPreview(undefined);
    retry(value => value + 1);
  }

  useEffect(() => {
    if (!validToken || !uid || needsSignIn || offline) return;
    let live = true;
    let settled = false;
    const timer = setTimeout(() => { if (live && !settled) setSlow(true); }, PREVIEW_DELAY_MS);
    // Hashing runs alongside validation. A cached preview never authorizes a join.
    const key = digestStringAsync(CryptoDigestAlgorithm.SHA256, token).catch(() => undefined);
    void key.then(hash => {
      if (live && !settled && hash) setCached(previews.read(hash, Date.now()));
    });
    void withBudgetSession(uid, headers => openInviteLink(token, 'preview', headers)).then(
      result => {
        if (!live) return;
        settled = true;
        indicator.finish();
        clearTimeout(timer);
        void key.then(hash => { if (live && hash) previews.save(hash, result, Date.now()); });
        setError('');
        setPreview(result);
      },
      reason => {
        if (!live) return;
        settled = true;
        indicator.finish();
        clearTimeout(timer);
        previews.clear();
        setCached(undefined);
        setError(reason instanceof ApiError && reason.status === 404 ? 'invalid' : 'loadError');
      },
    );
    return () => { live = false; clearTimeout(timer); };
  }, [uid, token, validToken, needsSignIn, offline, withBudgetSession, attempt, previews, indicator]);

  async function submit() {
    if (!uid || !preview || pending.current || offline || needsSignIn) return;
    if (preview.member) {
      pending.current = true;
      // Build the native back stack in one operation without focusing the list.
      router.replace({
        pathname: '/groups/[id]',
        params: { id: String(preview.groupId), name: preview.name },
      }, { withAnchor: true });
      return;
    }
    previews.clear();
    setCached(undefined);
    pending.current = true;
    const task = operation.begin();
    if (!task) { pending.current = false; return; }
    try {
      const result = await withBudgetSession(uid, headers => openInviteLink(token, 'join', headers));
      if (!task.visible()) return;
      if (result.member) setPreview(result);
      else {
        Alert.alert(labels.invitation, copy.sent);
        leave();
      }
    } catch (reason) {
      if (!task.visible()) return;
      setPreview(undefined);
      setError(reason instanceof ApiError && reason.status === 404 ? 'invalid' :
        reason instanceof ApiError && reason.status === 409 ? 'pending' : 'joinError');
    } finally {
      pending.current = false;
      task.finish();
    }
  }

  if (!preview && !error && !refreshing) {
    return <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
        <FormHeader title={labels.invitation} onBack={leave} disabled={false} />
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
          {cached && <GroupInviteCard invitation={cached} title={copy.from(cached.invitedBy, cached.name)}
            expiresLabel={copy.expires} />}
          {slow && <ActivityIndicator accessibilityLabel={translations.common.loading} color={colors.accent} />}
        </ScrollView>
      </SafeAreaView>
    </ScreenBackground>;
  }

  return <ScreenBackground>
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
      <FormHeader title={labels.invitation} onBack={leave} disabled={false} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        {preview && !error && !refreshing
          ? <GroupInviteCard invitation={preview} title={copy.from(preview.invitedBy, preview.name)} expiresLabel={copy.expires} />
          : <InfoMessage tone={refreshing || !error || offline ? 'info' : 'error'}>{refreshing ? translations.common.loading : error || translations.common.loading}</InfoMessage>}
        {preview?.member && !error && !refreshing && (
          <InfoMessage>{copy.memberNotice}</InfoMessage>
        )}
        {preview && !error && !refreshing && <AppButton nativeGlass variant="primary" loading={busy} disabled={offline || busy}
          title={preview.member ? copy.open : copy.join} onPress={() => void submit()} />}
        {(canRetry || refreshing) && <AppButton nativeGlass rightIcon="refreshClockwise" spinIcon title={copy.reload}
          loading={refreshing} disabled={offline || !uid || needsSignIn} onPress={reload} />}
        <AppButton nativeGlass rightIcon="cancel" title={translations.common.cancel} disabled={busy} onPress={leave} />
      </ScrollView>
    </SafeAreaView>
  </ScreenBackground>;
}
