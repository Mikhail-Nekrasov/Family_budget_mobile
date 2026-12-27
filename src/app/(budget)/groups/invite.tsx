import { sendInviteLink } from '@/services/send-invite-link';
import * as Clipboard from 'expo-clipboard';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { useOffline } from '@/hooks/use-offline';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, RefreshControl, Share, Keyboard, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { inviteGroupMember, createInviteLink, listInviteLinks, decideInviteLink, type InviteLink } from '@/api/api-groups';
import { ApiError } from '@/api/api-error';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { formStyles as styles } from '@/components/form-styles';
import { ScreenBackground } from '@/components/screen-background';
import { useDismissOnOutsideTap } from '@/hooks/use-dismiss-on-outside-tap';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function InviteGroupMemberScreen() {
  const { groupId, owner } = useLocalSearchParams<{ groupId: string; owner?: string }>();
  const id = Number(groupId);
  const router = useRouter();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const offline = useOffline();
  const { translations, locale } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const { outsideTapHandlers, markInsideTouch } = useDismissOnOutsideTap(true, Keyboard.dismiss);

  const copy = labels.inviteLinks;
  const [byLink, setByLink] = useState(owner !== '0');
  const [links, setLinks] = useState<InviteLink[]>([]);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const { refresh } = useGroupDirectory();
  const uid = user?.userId;

  useEffect(() => {
    if (!byLink || offline || !uid || needsSignIn || !Number.isSafeInteger(id)) return;
    let live = true;
    void withBudgetSession(uid, () => listInviteLinks(id)).then(
      result => { if (live) setLinks(result); },
      () => { if (live) setNotice(labels.inviteError); },
    );
    return () => { live = false; };
  }, [byLink, uid, needsSignIn, offline, id, revision, withBudgetSession, labels.inviteError]);

  async function linkAction(link?: InviteLink, approve = false) {
    if (!uid || pending.current || offline || needsSignIn || !Number.isSafeInteger(id)) return;
    pending.current = true;
    setBusy(true);
    setNotice('');
    try {
      if (link) {
        await withBudgetSession(uid, headers => decideInviteLink(id, link, approve, headers));
        if (approve) void refresh();
      } else {
        const { copied, opened } = await sendInviteLink(
          () => withBudgetSession(uid, headers => createInviteLink(id, headers)),
          url => Clipboard.setStringAsync(url),
          url => Share.share({ message: url }),
        );
        setNotice(copied ? copy.copied : copy.copyError);
        if (!opened) Alert.alert(copy.shareError, copied ? copy.copied : copy.copyError);
      }
    } catch (error) {
      Alert.alert(labels.invitation, !link && error instanceof ApiError && error.status === 409
        ? copy.limit : labels.inviteError);
    } finally {
      pending.current = false;
      setBusy(false);
      setRevision(value => value + 1);
    }
  }

  async function send() {
    if (!user || needsSignIn || !Number.isSafeInteger(id) || !username.trim() || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await withBudgetSession(user.userId, (headers) => inviteGroupMember(id, username.trim(), headers));
      Alert.alert(labels.invitation, labels.sent, [{ text: translations.common.ok, onPress: () => router.back() }]);
    } catch (error) {
      let message = labels.inviteError;
      if (error instanceof ApiError && error.status === 404 && error.message === 'User not found') {
        message = labels.userNotFound;
      } else if (error instanceof ApiError && error.status === 409) {
        if (error.message === 'User already has an invitation to this group') message = labels.invitePending;
        if (error.message === 'User is already a group member') message = labels.alreadyMember;
      }
      Alert.alert(labels.invitation, message, [{ text: translations.common.ok }]);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen} {...outsideTapHandlers}>
        <FormHeader title={labels.invite} onBack={() => router.back()} disabled={busy} />
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={{ flexDirection: 'row', margin: 16, gap: 6 }}>
            {(owner === '0' ? [false] : [true, false]).map(tab =>
              <Pressable key={String(tab)} accessibilityRole="tab" accessibilityState={{ selected: byLink === tab }}
                disabled={busy} onPress={() => { Keyboard.dismiss(); setByLink(tab); setNotice(''); }}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 16,
                  backgroundColor: byLink === tab ? colors.surface : 'transparent' }}>
                <Text style={{ textAlign: 'center', fontWeight: byLink === tab ? '700' : '400',
                  color: byLink === tab ? colors.textPrimary : colors.textSecondary }}>{tab ? copy.link : copy.username}</Text>
              </Pressable>)}
          </View>
          {byLink ? <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 12, paddingBottom: 24 }}
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => setRevision(v => v + 1)} />}>
            <Text style={{ color: colors.textSecondary, fontSize: 16 }}>{copy.hint}</Text>
            {!!notice && <Text style={{ color: colors.textPrimary }}>{notice}</Text>}
            {links.length >= 10 && <Text style={{ color: colors.textPrimary }}>{copy.limit}</Text>}
            {links.map(link => <View key={link.id} style={{ borderRadius: 16, backgroundColor: colors.surface, padding: 14, gap: 8 }}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>{link.username ?? (copy.item + ' №' + link.id)}</Text>
              <Text style={{ color: colors.textSecondary }}>{copy.expires} {new Date(link.expires).toLocaleString(locale)}</Text>
              {link.applicant !== null && <AppButton nativeGlass compact variant="primary" title={labels.accept}
                disabled={busy || offline} onPress={() => void linkAction(link, true)} />}
              <AppButton compact nativeGlass variant="danger" title={link.applicant !== null ? labels.decline : copy.revoke}
                disabled={busy || offline} onPress={() => void linkAction(link)} />
            </View>)}
          </ScrollView> :
          <View style={styles.content}>
            <Text style={[styles.label, { color: colors.textPrimary }]}>{translations.auth.username}</Text>
            <View onTouchStartCapture={markInsideTouch}>
              <TextInput value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false}
              editable={!busy} accessibilityLabel={translations.auth.username}
              style={[styles.input, { color: colors.textPrimary, backgroundColor: colors.surface, borderColor: colors.border }]} />
            </View>
          </View>}
        </KeyboardAvoidingView>
        <View style={[styles.actions, { marginBottom: -Math.min(24, bottom) }]}>
          <AppButton title={byLink ? copy.send : labels.send} nativeGlass variant="primary" rightIcon={byLink ? undefined : "check"} loading={busy}
            disabled={offline || (byLink ? links.length >= 10 : !username.trim()) || !user || needsSignIn} onPress={() => { if (byLink) void linkAction(); else void send(); }} />
          <AppButton title={translations.common.cancel} nativeGlass rightIcon="cancel" disabled={busy} onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}
