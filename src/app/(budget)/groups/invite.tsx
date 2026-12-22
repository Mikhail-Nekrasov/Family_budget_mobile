import { useOffline } from '@/hooks/use-offline';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { inviteGroupMember } from '@/api/api-groups';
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
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const id = Number(groupId);
  const router = useRouter();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const offline = useOffline();
  const { translations } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const { outsideTapHandlers, markInsideTouch } = useDismissOnOutsideTap(true, Keyboard.dismiss);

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
          <View style={styles.content}>
            <Text style={[styles.label, { color: colors.textPrimary }]}>{translations.auth.username}</Text>
            <View onTouchStartCapture={markInsideTouch}>
              <TextInput value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false}
              editable={!busy} accessibilityLabel={translations.auth.username}
              style={[styles.input, { color: colors.textPrimary, backgroundColor: colors.surface, borderColor: colors.border }]} />
            </View>
          </View>
        </KeyboardAvoidingView>
        <View style={[styles.actions, { marginBottom: -Math.min(24, bottom) }]}>
          <AppButton title={labels.send} nativeGlass variant="primary" rightIcon="check" loading={busy}
            disabled={offline || !username.trim() || !user || needsSignIn} onPress={() => { void send(); }} />
          <AppButton title={translations.common.cancel} nativeGlass rightIcon="cancel" disabled={busy} onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}
