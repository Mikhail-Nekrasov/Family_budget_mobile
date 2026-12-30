import { InfoMessage } from '@/components/info-message';
import { usePendingSave } from '@/hooks/use-pending-save';
import { GroupInviteCard } from '@/components/groups/group-card';
import { ScreenTabs } from '@/components/screen-tabs';
import { sendInviteLink } from '@/services/send-invite-link';
import * as Clipboard from 'expo-clipboard';
import { useGroupDirectory } from '@/components/groups/group-directory';
import { useOffline } from '@/hooks/use-offline';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, RefreshControl, Share, Keyboard, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { inviteGroupMember, createInviteLink, decideInviteLink, type InviteLink } from '@/api/api-groups';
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
  const { translations } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const [username, setUsername] = useState('');
  const operation = usePendingSave(`invite:${user?.userId}:${id}`);
  const busy = operation.busy;
  const { outsideTapHandlers, markInsideTouch } = useDismissOnOutsideTap(true, Keyboard.dismiss);

  const copy = labels.inviteLinks;
  const [byLink, setByLink] = useState(owner !== '0');
  const { links: ownedLinks, refreshInvitations, invalidateInbox, inboxFailed } = useGroupDirectory();
  const links = ownedLinks.filter(row => row.groupId === id).map(row => row.link);
  const [notice, setNotice] = useState('');
  const uid = user?.userId;

  useEffect(() => {
    if (!byLink || offline || !uid || needsSignIn || !Number.isSafeInteger(id)) return;
    void refreshInvitations();
  }, [byLink, uid, needsSignIn, offline, id, refreshInvitations]);

  function confirmRevoke(link: InviteLink) {
    if (busy || offline || needsSignIn) return;
    Alert.alert(copy.revokeTitle, copy.revokeMessage, [
      { text: translations.common.cancel, style: 'cancel' },
      { text: copy.revoke, style: 'destructive', onPress: () => void linkAction(link) },
    ]);
  }

  async function linkAction(link?: InviteLink) {
    if (!uid || busy || offline || needsSignIn || !Number.isSafeInteger(id)) return;
    const task = operation.begin();
    if (!task) return;
    setNotice('');
    try {
      if (link) {
        await withBudgetSession(uid, headers => decideInviteLink(id, link, false, headers));
        invalidateInbox(link.id);
      } else {
        const { copied, opened } = await sendInviteLink(
          () => withBudgetSession(uid, headers => createInviteLink(id, headers)),
          url => task.visible() ? Clipboard.setStringAsync(url) : Promise.resolve(false),
          async url => { if (task.visible()) await Share.share({ message: url }); },
        );
        if (!task.visible()) return;
        if (!copied) setNotice(copy.copyError);
        if (!opened) Alert.alert(copy.shareError);
      }
    } catch (error) {
      if (task.visible()) Alert.alert(labels.invitation, !link && error instanceof ApiError && error.status === 409
        ? copy.limit : labels.inviteError);
    } finally {
      task.finish();
      invalidateInbox();
      void refreshInvitations();
    }
  }

  async function send() {
    if (!user || needsSignIn || !Number.isSafeInteger(id) || !username.trim() || busy) return;
    const task = operation.begin();
    if (!task) return;
    try {
      await withBudgetSession(user.userId, (headers) => inviteGroupMember(id, username.trim(), headers));
      if (task.visible()) Alert.alert(labels.invitation, labels.sent, [{ text: translations.common.ok, onPress: () => { if (task.visible()) router.back(); } }]);
    } catch (error) {
      let message = labels.inviteError;
      if (error instanceof ApiError && error.status === 404 && error.message === 'User not found') {
        message = labels.userNotFound;
      } else if (error instanceof ApiError && error.status === 409) {
        if (error.message === 'User already has an invitation to this group') message = labels.invitePending;
        if (error.message === 'User is already a group member') message = labels.alreadyMember;
      }
      if (task.visible()) Alert.alert(labels.invitation, message, [{ text: translations.common.ok }]);
    } finally {
      task.finish();
    }
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen} {...outsideTapHandlers}>
        <FormHeader title={labels.invite} onBack={() => { operation.detach(); router.back(); }} disabled={false} />
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          {owner !== '0' && <View style={{ flexDirection: 'row', height: 48, marginVertical: 12, marginHorizontal: 20 }}>
            <ScreenTabs options={[{ value: 'link', label: copy.link }, { value: 'username', label: copy.username }]}
              value={byLink ? 'link' : 'username'} onChange={value => {
                if (busy) return;
                Keyboard.dismiss();
                setByLink(value === 'link');
                setNotice('');
              }} singleLine />
          </View>}
          {byLink ? <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 12, paddingBottom: 24 }}
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => void refreshInvitations()} />}>
            <View style={{ backgroundColor: colors.background, borderRadius: 16, padding: 16,
              borderColor: colors.border, borderWidth: 1 }}>
              <Text style={{ color: colors.textPrimary, fontSize: 16, lineHeight: 23 }}>{copy.hint}</Text>
            </View>
            {inboxFailed && <InfoMessage tone={offline ? 'info' : 'error'}>{labels.inviteError}</InfoMessage>}
            {!!notice && <InfoMessage tone="error">{notice}</InfoMessage>}
            {links.length >= 10 && <InfoMessage tone="warning">{copy.limit}</InfoMessage>}
            {links.filter(link => link.applicant === null).map(link => <View key={link.id} style={{ gap: 8 }}>
              <GroupInviteCard ownerId={uid} invitation={link} title={copy.item(link.groupName)} expiresLabel={copy.expires}>
                <View style={{ borderRadius: 24, overflow: 'hidden' }}>
                  <AppButton iconOnly nativeGlass variant="danger" rightIcon="delete" title={copy.revoke}
                    disabled={busy || offline} onPress={() => confirmRevoke(link)} />
                </View>
              </GroupInviteCard>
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
          <AppButton title={byLink ? copy.send : labels.send} nativeGlass variant="primary" rightIcon="check" loading={busy}
            disabled={offline || (byLink ? links.length >= 10 : !username.trim()) || !user || needsSignIn} onPress={() => { if (byLink) void linkAction(); else void send(); }} />
          <AppButton title={translations.common.cancel} nativeGlass rightIcon="cancel" disabled={busy} onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}
