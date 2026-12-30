import { StartupEmptyLayout, useStartupScreenLayout } from '@/components/startup-layout';
import { useOffline } from '@/hooks/use-offline';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import ReorderableList, { useReorderableDrag } from 'react-native-reorderable-list';
import { SafeAreaView } from 'react-native-safe-area-context';

import { saveGroupOrder } from '@/api/api-groups';
import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { GroupCard } from '@/components/groups/group-card';
import { useGroupDirectory, type GroupDirectoryItem } from '@/components/groups/group-directory';
import { ScreenBackground } from '@/components/screen-background';
import { ScreenTabs } from '@/components/screen-tabs';
import { useReorderDraft } from '@/hooks/use-reorder-draft';
import { useLanguage } from '@/hooks/use-language';
import { useThemeColors } from '@/hooks/use-theme-colors';

type GroupRow = GroupDirectoryItem & { syncId: string };

function ReorderableGroupCard({ group, saving }: { group: GroupRow; saving: boolean }) {
  const drag = useReorderableDrag();
  return <GroupCard name={group.name} iconKey={group.iconKey} iconColor={group.iconColor} members={group.members}
    onLongPress={saving ? undefined : drag} />;
}

export default function GroupsScreen() {
  const offline = useOffline();
  const { groups, localReady, ready, order, setOrder, loading, failed, refresh } = useGroupDirectory();
  const { user, needsSignIn, withBudgetSession } = useBudgetAuth();
  const { translations } = useLanguage();
  const labels = translations.groups;
  const colors = useThemeColors();
  const router = useRouter();
  const { tab: requestedTab, changed } =
    useLocalSearchParams<{ tab?: 'active' | 'archived'; changed?: string }>();
  const [tab, setTab] = useState<'active' | 'archived'>(requestedTab ?? 'active');
  const [applied, setApplied] = useState(changed);
  if (changed && changed !== applied) {
    setApplied(changed);
    setTab(requestedTab ?? 'active');
  }
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const openGroup = useCallback((id: string, name: string) => {
    router.push({ pathname: '/groups/[id]', params: { id, name } });
  }, [router]);

  const [orderError, setOrderError] = useState(false);
  const draft = useReorderDraft<GroupRow>({
    save: async (rows) => {
      if (!user || needsSignIn) throw new Error('Group order requires a session');
      const saved = await withBudgetSession(user.userId, (headers) =>
        saveGroupOrder(tab === 'archived', rows.map((row) => row.id), headers));
      setOrder(saved);
    },
    onSaved: () => setOrderError(false),
    onError: () => setOrderError(true),
  });
  const visible = useMemo(() => {
    const rank = new Map(order[tab].map((id, index) => [id, index]));
    return groups.filter((group) => (group.mode === 'ARCHIVED') === (tab === 'archived'))
      .sort((left, right) => (rank.get(left.id) ?? Infinity) - (rank.get(right.id) ?? Infinity))
      .map((group) => ({ ...group, syncId: String(group.id) }));
  }, [groups, order, tab]);
  const cards = useMemo(() => visible.map(group => (
    <GroupCard key={group.id} name={group.name} iconKey={group.iconKey} iconColor={group.iconColor}
      members={group.members}
      onPress={() => openGroup(String(group.id), group.name)} />
  )), [visible, openGroup]);

  const markReady = useStartupScreenLayout('groups', localReady);
  return (
    <ScreenBackground>
      <StartupEmptyLayout onLayout={markReady} />
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        <View style={styles.top}>
          <AppButton title={labels.create} nativeGlass rightSymbol="＋"
            disabled={offline || !!draft.draftRows || tab === 'archived' || !user || needsSignIn}
            onPress={() => router.push('/groups/new')} />
          <View style={styles.tabs}>
            <ScreenTabs options={[{ value: 'active', label: labels.active }, { value: 'archived', label: labels.archived }]}
              value={tab} onChange={(value) => {
                if (draft.saving) return;
                draft.cancel();
                setOrderError(false);
                setTab(value);
              }} singleLine />
          </View>
        </View>

        {draft.draftRows ? (
          <ReorderableList data={draft.draftRows} keyExtractor={(row) => row.syncId}
            contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}
            dragEnabled={!draft.saving} onReorder={({ from, to }) => draft.move(from, to)}
            renderItem={({ item }) => <ReorderableGroupCard group={item} saving={draft.saving} />} />
        ) : (
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}
            contentInsetAdjustmentBehavior="never" keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => { void refresh(); }} />}>
            {ready && visible.length === 0 && !loading && !failed && <Text style={[styles.empty, { color: colors.textSecondary }]}>
                {tab === 'archived' ? labels.noArchived : labels.empty}
              </Text>}
            {cards}
          </ScrollView>
        )}
        {(visible.length > 1 || draft.draftRows) && (
          <View style={styles.footer}>
            <AppButton nativeGlass keepTitleCentered
              title={draft.draftRows ? translations.common.finishReordering : translations.common.reorder}
              rightIcon={draft.draftRows ? 'check' : undefined}
              disabled={offline || draft.saving}
              onPress={() => {
                setOrderError(false);
                if (draft.draftRows) void draft.finish();
                else draft.begin(visible);
              }} />
          </View>
        )}
        {orderError && <Text accessibilityRole="alert"
          style={[styles.feedback, { color: colors.danger }]}>{labels.orderError}</Text>}
        {(failed) && <Text accessibilityRole="alert"
          style={[styles.feedback, { color: colors.danger }]}>{labels.error}</Text>}

      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { paddingHorizontal: 20, paddingTop: 12, gap: 12 },
  content: { padding: 20, gap: 4 },
  tabs: { flexDirection: 'row', height: 48 },
  empty: { marginTop: 24, textAlign: 'center', fontSize: 16 },
  footer: { paddingHorizontal: 20, paddingVertical: 8 },
  feedback: { paddingHorizontal: 20, paddingBottom: 8 },
});
