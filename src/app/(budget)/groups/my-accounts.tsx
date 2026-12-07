import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';

import { getGroup } from '@/api/api-groups';
import { useBudgetAuth } from '@/components/budget-auth';
import { FormHeader } from '@/components/form-header';
import { PersonalAccountsPicker } from '@/components/groups/personal-accounts-picker';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

const EMPTY_SELECTION = {};

export default function MyGroupAccountsRoute() {
  const { groupId: rawId, joined, mode, name } = useLocalSearchParams<{ groupId: string; joined?: string; mode?: string; name?: string }>();
  const router = useRouter();
  const groupId = Number(rawId);
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const userId = needsSignIn ? undefined : user?.userId;
  const { translations } = useLanguage();
  const colors = useThemeColors();
  const [writable, setWritable] = useState<boolean | undefined>(mode ? mode === 'ACTIVE' : undefined);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const closeAfterSave = useRef(false);

  usePreventRemove(saving, () => {});

  useEffect(() => {
    if (!saving && closeAfterSave.current) {
      closeAfterSave.current = false;
      router.replace({ pathname: '/groups/[id]', params: { id: String(groupId), name } });
    }
  }, [groupId, name, router, saving]);

  useEffect(() => {
    if (!userId || !Number.isSafeInteger(groupId) || groupId <= 0) return;
    let active = true;
    void withBudgetSession(userId, () => getGroup(groupId))
      .then((group) => { if (active) setWritable(group.mode === 'ACTIVE'); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [groupId, userId, withBudgetSession]);

  function close() {
    if (joined || !router.canGoBack()) {
      if (saving) closeAfterSave.current = true;
      else router.replace({ pathname: '/groups/[id]', params: { id: String(groupId), name } });
    } else {
      router.back();
    }
  }

  if (writable !== undefined) {
    return <PersonalAccountsPicker groupId={groupId} writable={writable} initial={EMPTY_SELECTION}
      onSaveDraft={() => {}} onClose={close} onBusyChange={setSaving} />;
  }
  return <ScreenBackground>
    <FormHeader title={translations.sharing.title} disabled={false} onBack={close} />
    {failed && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{translations.sharing.loadError}</Text>}
  </ScreenBackground>;
}
