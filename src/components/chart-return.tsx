import { useFocusEffect } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { FlatList, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { AppButton } from '@/components/app-button';
import { useLanguage } from '@/hooks/use-language';

export function useChartReturn<T>(selection: string, threshold: number | null) {
  const list = useRef<FlatList<T>>(null);
  const previous = useRef(selection);
  const offset = useRef(0);
  const focused = useRef(false);
  const shown = useRef(false);
  const [visibility, setVisibility] = useState({ selection, visible: false });
  if (visibility.selection !== selection) setVisibility({ selection, visible: false });
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    if (previous.current === selection) return;
    previous.current = selection;
    offset.current = 0;
    shown.current = false;
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [selection]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    if (offset.current > 0) list.current?.scrollToOffset({ offset: offset.current, animated: false });
    return () => { focused.current = false; };
  }, []));

  const onScroll = useCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!focused.current) return;
    offset.current = Math.max(0, nativeEvent.contentOffset.y);
    const next = offset.current >= (threshold ?? Math.max(1, nativeEvent.layoutMeasurement.height));
    if (next !== shown.current) {
      shown.current = next;
      setVisibility({ selection, visible: next });
    }
  }, [selection, threshold]);

  const goUp = useCallback(() => {
    list.current?.scrollToOffset({ offset: 0, animated: !reduced });
  }, [reduced]);
  return { list, onScroll, visible: visibility.visible, goUp };
}

export function ChartReturnButton({ onPress, pinned = false }: { onPress: () => void; pinned?: boolean }) {
  const { translations } = useLanguage();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ position: 'absolute', right: insets.right + 16, bottom: insets.bottom + 12 }}>
      <AppButton nativeGlass iconOnly rightIcon="toChart" title={pinned ? translations.settings.listTop : translations.filters.toChart} onPress={onPress} />
    </View>
  );
}
