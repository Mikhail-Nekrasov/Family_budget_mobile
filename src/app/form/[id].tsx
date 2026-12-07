import { useIsFocused, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { View } from 'react-native';

import { useFormStore } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';

export default function FormRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useFormStore();
  const form = useSyncExternalStore(store.subscribe, () => store.get(id));
  const router = useRouter();
  const focused = useIsFocused();
  const colors = useThemeColors();

  // Let the form handle cancellation, including any in-progress save.
  usePreventRemove(form !== undefined, () => form?.onBack());

  useEffect(() => {
    if (!focused || form) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [focused, form, router]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {form?.children}
    </View>
  );
}
