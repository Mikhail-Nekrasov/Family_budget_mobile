import { usePendingSave } from '@/hooks/use-pending-save';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text } from 'react-native';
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
  const [requestError, setError] = useState('');
  const [attempt, retry] = useState(0);
  const operation = usePendingSave(`join:${uid}:${preview?.groupId}`);
  const busy = operation.busy;
  const pending = useRef(false);
  const leave = () => { operation.detach(); router.dismissTo('/groups'); };

  const validToken = /^[\w-]{43}$/.test(token);
  const error = !validToken ? copy.invalid :
    !uid || needsSignIn || offline ? labels.inviteError : requestError;

  function reload() {
    setError('');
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
        clearTimeout(timer);
        void key.then(hash => { if (live && hash) previews.save(hash, result, Date.now()); });
        setError('');
        setPreview(result);
      },
      reason => {
        if (!live) return;
        settled = true;
        clearTimeout(timer);
        previews.clear();
        setCached(undefined);
        setError(reason instanceof ApiError && reason.status === 404 ? copy.invalid : labels.inviteError);
      },
    );
    return () => { live = false; clearTimeout(timer); };
  }, [uid, token, validToken, needsSignIn, offline, withBudgetSession, attempt, previews, copy.invalid, labels.inviteError]);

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
      setError(reason instanceof ApiError && reason.status === 404 ? copy.invalid :
        reason instanceof ApiError && reason.status === 409 ? labels.invitePending : labels.inviteError);
    } finally {
      pending.current = false;
      task.finish();
    }
  }

  if (!preview && !error) {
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
        {preview && !error
          ? <GroupInviteCard invitation={preview} title={copy.from(preview.invitedBy, preview.name)} expiresLabel={copy.expires} />
          : <Text style={{ color: colors.textPrimary }}>{error || translations.common.loading}</Text>}
        {preview?.member && !error && (
          <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>{copy.memberNotice}</Text>
        )}
        {preview && !error && <AppButton nativeGlass variant="primary" loading={busy} disabled={offline || busy}
          title={preview.member ? copy.open : copy.join} onPress={() => void submit()} />}
        {error === labels.inviteError && <AppButton title={copy.reload} disabled={offline || !uid || needsSignIn} onPress={reload} />}
        <AppButton title={translations.common.cancel} disabled={busy} onPress={leave} />
      </ScrollView>
    </SafeAreaView>
  </ScreenBackground>;
}
