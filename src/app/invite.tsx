import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '@/api/api-error';
import { openInviteLink, type LinkPreview } from '@/api/api-groups';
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
  const [preview, setPreview] = useState<LinkPreview>();
  const [requestError, setError] = useState('');
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const leave = () => router.replace('/groups');

  const validToken = /^[\w-]{43}$/.test(token);
  const error = !validToken ? copy.invalid :
    !uid || needsSignIn || offline ? labels.inviteError : requestError;

  function reload() {
    setError('');
    setPreview(undefined);
    retry(value => value + 1);
  }

  useEffect(() => {
    if (!validToken || !uid || needsSignIn || offline) return;
    let live = true;
    void withBudgetSession(uid, headers => openInviteLink(token, 'preview', headers)).then(
      result => {
        if (!live) return;
        setError('');
        setPreview(result);
      },
      reason => { if (live) setError(reason instanceof ApiError && reason.status === 404 ? copy.invalid : labels.inviteError); },
    );
    return () => { live = false; };
  }, [uid, token, validToken, needsSignIn, offline, withBudgetSession, attempt, copy.invalid, labels.inviteError]);

  async function submit() {
    if (!uid || !preview || pending.current || offline || needsSignIn) return;
    if (preview.member) {
      router.replace({ pathname: '/groups/[id]', params: { id: String(preview.groupId) } });
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const result = await withBudgetSession(uid, headers => openInviteLink(token, 'join', headers));
      if (result.member) setPreview(result);
      else {
        Alert.alert(labels.invitation, copy.sent);
        leave();
      }
    } catch (reason) {
      setPreview(undefined);
      setError(reason instanceof ApiError && reason.status === 404 ? copy.invalid :
        reason instanceof ApiError && reason.status === 409 ? labels.invitePending : labels.inviteError);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <ScreenBackground>
    <SafeAreaView style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
      <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 20, gap: 16 }}>
        <Text style={{ color: colors.textSecondary }}>{labels.invitation}</Text>
        <Text style={{ color: colors.textPrimary, fontSize: 22, fontWeight: '600' }}>
          {error || preview?.name || translations.common.loading}
        </Text>
        {preview && !error && <AppButton nativeGlass variant="primary" loading={busy} disabled={offline || busy}
          title={preview.member ? copy.open : copy.join} onPress={() => void submit()} />}
        {error === labels.inviteError && <AppButton title={copy.reload} disabled={offline || !uid || needsSignIn} onPress={reload} />}
        <AppButton title={translations.common.cancel} disabled={busy} onPress={leave} />
      </View>
    </SafeAreaView>
  </ScreenBackground>;
}
