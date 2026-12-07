import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { assignOwnerAndLeave, listOwnershipCandidates, type OwnershipCandidate } from '@/api/api-groups';
import { AccountCardSurface } from '@/components/accounts/account-card';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { formStyles } from '@/components/form-styles';
import { groupCardLayout, Initials } from '@/components/groups/group-card';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function AssignGroupOwnerScreen() {
  const { groupId, name } = useLocalSearchParams<{ groupId: string; name: string }>();
  const router = useRouter();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const labels = translations.groups;
  const [members, setMembers] = useState<OwnershipCandidate[]>([]);
  const [selected, setSelected] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [left, setLeft] = useState(false);
  const pending = useRef(false);

  usePreventRemove(busy, () => {});

  useEffect(() => {
    if (left && !busy) router.dismissTo('/groups');
  }, [busy, left, router]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void withBudgetSession(userId, () => listOwnershipCandidates(Number(groupId)))
      .then((rows) => { if (active) setMembers(rows); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [groupId, userId, withBudgetSession]);

  async function save() {
    if (!userId || selected === undefined || pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await withBudgetSession(userId, (headers) => assignOwnerAndLeave(Number(groupId), selected, headers));
      setLeft(true);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={formStyles.screen}>
        <FormHeader title={`${labels.leave} ${name}`} onBack={() => router.back()} disabled={busy} />
        <ScrollView contentContainerStyle={formStyles.content}>
          <Text style={{ color: colors.textPrimary }}>{labels.ownerCannotLeave}</Text>
          {failed && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{labels.leaveError}</Text>}
          {members.map((member) => (
            <Pressable key={member.userId} disabled={!member.eligible || busy} accessibilityRole="radio"
              accessibilityState={{ checked: selected === member.userId, disabled: !member.eligible || busy }}
              onPress={() => setSelected(member.userId)}
              style={[groupCardLayout, member.eligible ? null : { backgroundColor: colors.surface, opacity: 0.6 }]}>
              {member.eligible && <AccountCardSurface />}
              <Initials name={member.username} />
              <Text style={{ flex: 1, color: colors.textPrimary }}>{member.username}</Text>
              {member.eligible && <View style={{ width: 23, height: 23, borderRadius: 12, borderWidth: 1,
                borderColor: selected === member.userId ? colors.accent : colors.border, justifyContent: 'center', alignItems: 'center' }}>
                {selected === member.userId && <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: colors.accent }} />}
              </View>}
            </Pressable>
          ))}
        </ScrollView>
        <View style={formStyles.actions}>
          <AppButton title={labels.assignAndLeave} nativeGlass variant="primaryDanger" disabled={selected === undefined || busy}
            loading={busy} onPress={() => Alert.alert(labels.assignAndLeaveConfirm, undefined, [
              { text: translations.common.cancel, style: 'cancel' },
              { text: translations.common.confirmAction, style: 'destructive', onPress: () => { void save(); } },
            ])} />
          <AppButton title={translations.common.cancel} nativeGlass disabled={busy} onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}
