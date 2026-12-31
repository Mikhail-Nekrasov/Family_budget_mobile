import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { AppButton } from '@/components/app-button';
import { ActionIcon } from '@/components/icons/action-icon';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { nextEntryOrder, normalizeSearch, resetCaption, type EntryOrder } from '@/utils/entry-search';

export function SearchCollapse({ open, children }: { open: boolean; children: ReactNode }) {
  const height = useSharedValue(0);
  const expanded = useRef(false);
  const style = useAnimatedStyle(() => ({ minHeight: height.get() }));

  // Measure the inner content independently of the temporary outer minimum.
  return (
    <Animated.View style={style}>
      <View onLayout={event => {
        const next = event.nativeEvent.layout.height;
        if (open) {
          expanded.current = true;
          height.set(next);
        } else if (expanded.current) {
          expanded.current = false;
          height.set(withTiming(next, { duration: 220, easing: Easing.out(Easing.cubic) }, finished => {
            if (finished) height.set(0);
          }));
        }
      }}>
        {children}
      </View>
    </Animated.View>
  );
}

const sortIcons = {
  newest: 'dateDown', oldest: 'dateUp', largest: 'coinsDown', smallest: 'coinsUp',
} as const;

let categoryOrder: EntryOrder = 'newest';
function rememberCategoryOrder(order: EntryOrder) {
  categoryOrder = order;
}

export function useEntrySearch(category = false) {
  const [order, setOrder] = useState<EntryOrder>(() => category ? categoryOrder : 'newest');
  const { translations: { filters: f } } = useLanguage();
  const [open, setOpen] = useState(false);
  const [dragged, setDragged] = useState(false);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!text) return;
    const timer = setTimeout(() => setQuery(normalizeSearch(text)), 200);
    return () => clearTimeout(timer);
  }, [text]);
  function input(value: string) {
    setText(value);
    if (!value) setQuery('');
  }
  function toggle() {
    setDragged(false);
    if (open) {
      Keyboard.dismiss();
      blur();
      return;
    }
    setOpen(true);
  }
  function select(next: EntryOrder) {
    if (category) rememberCategoryOrder(next);
    setOrder(next);
  }
  function reset() {
    setDragged(false);
    Keyboard.dismiss();
    input('');
    setOpen(false);
    select('newest');
  }
  function blur() {
    if (!text.trim()) {
      input('');
      setOpen(false);
    }
  }
  function collapse() {
    if (!open) return;
    Keyboard.dismiss();
    if (text.trim()) return;
    setDragged(true);
    blur();
  }
  function sort() {
    Keyboard.dismiss();
    select(nextEntryOrder(order));
  }
  const labels: (string | false)[] = [
    (open || !!text.trim()) && f.searchEntries,
    order === 'oldest' && f.dateAscending,
    order === 'largest' && f.amountDescending,
    order === 'smallest' && f.amountAscending,
  ];
  return { order, open, dragged, setDragged, text, query, toggle, input, reset, sort, blur, collapse, labels,
    amount: order === 'largest' || order === 'smallest', active: labels.some(Boolean) };
}
type Search = ReturnType<typeof useEntrySearch>;

export function EntryTools({ search, vertical = false }: { search: Search; vertical?: boolean }) {
  const { translations: { filters: f } } = useLanguage();
  return <View style={{ flexDirection: vertical ? 'column-reverse' : 'row', gap: 6 }}>
    <AppButton nativeGlass iconOnly rightIcon="search" title={f.searchEntries} onPress={search.toggle}
      variant={search.open || search.text.trim() ? 'primary' : 'default'} />
    <AppButton nativeGlass iconOnly rightIcon={sortIcons[search.order]}
      title={`${f.sortEntries} · ${f[search.order]}`} onPress={search.sort}
      variant={search.order === 'newest' ? 'default' : 'primary'} />
  </View>;
}

export function EntrySearchField({ search, reset }: { search: Search; reset?: () => void }) {
  const colors = useThemeColors();
  const submitting = useRef(false);
  const { translations: { filters: f } } = useLanguage();
  return <>
    {search.open && <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14,
      borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginTop: 8 }}>
      <ActionIcon name="search" color={colors.textSecondary} />
      <TextInput submitBehavior="submit"
        onFocus={() => { submitting.current = false; }}
        onBlur={() => {
          if (!submitting.current) search.blur();
          submitting.current = false;
        }} autoFocus returnKeyType="search" autoCapitalize="none" autoCorrect={false}
        placeholder={f.searchEntries} accessibilityLabel={f.searchEntries} placeholderTextColor={colors.textSecondary}
        value={search.text} onChangeText={search.input} onSubmitEditing={() => {
          submitting.current = true;
          Keyboard.dismiss();
        }}
        style={{ flex: 1, minHeight: 48, color: colors.textPrimary, fontSize: 17 }} />
      {!!search.text && <Pressable accessibilityRole="button" accessibilityLabel={f.clearSearch}
        onPress={() => search.input('')} style={{ padding: 14 }}>
        <ActionIcon name="decline" color={colors.textSecondary} />
      </Pressable>}
    </View>}
    {reset && search.active && <Pressable accessibilityRole="button" onPress={reset}
      style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 20,
        minHeight: 44, paddingHorizontal: 18, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', marginTop: 8 }}>
      <Text style={{ color: colors.accent, textAlign: 'center' }}>{resetCaption(f.resetFilters, search.labels)}</Text>
    </Pressable>}
  </>;
}
