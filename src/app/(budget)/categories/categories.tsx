import { FormScreen } from '@/components/form-screen';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
} from 'react-native-safe-area-context';

import ReorderableList, { useReorderableDrag } from 'react-native-reorderable-list';

import { AppButton } from '@/components/app-button';
import { CategoryCard } from '@/components/categories/category-card';
import { CategoryForm } from '@/components/categories/category-form';
import { ScreenBackground } from '@/components/screen-background';
import { ScreenTabs } from '@/components/screen-tabs';
import {
  StartupEmptyLayout,
  startupPreloadEnabled,
  useStartupScreenLayout,
} from '@/components/startup-layout';
import { useFocusedList } from '@/hooks/use-focused-list';
import { useReorderDraft } from '@/hooks/use-reorder-draft';
import { useLanguage } from '@/hooks/use-language';
import type { Category } from '@/models/category';
import type { EntryType } from '@/models/entry-type';
import { getCategories, saveCategoryOrder } from '@/repositories/category-repository';

function ReorderableCategoryCard({ category }: { category: Category }) {
  const drag = useReorderableDrag();
  return <CategoryCard category={category} onPress={() => undefined} onLongPress={drag} />;
}

export default function CategoriesScreen() {
  const database = useSQLiteContext();
  const { translations } = useLanguage();

  const [type, setType] = useState<EntryType>('EXPENSE');
  const [createVisible, setCreateVisible] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const colors = useThemeColors();

  const { draftRows, saving, begin: beginReordering,
    move: moveCategory, finish: finishReordering, cancel: cancelReordering } = useReorderDraft<Category>({
    save: (rows) => saveCategoryOrder(database, type, rows.map(({ syncId }) => syncId)),
    onSaved: (rows) => setRows(rows),
    onError: () => Alert.alert(translations.categories.loadCategoriesError),
  });
  const reordering = draftRows !== null;

  const loadCategories = useCallback(
    (categoryType: EntryType) => getCategories(database, categoryType),
    [database],
  );

  const { rows: categories, status, setRows } = useFocusedList(
    type,
    loadCategories,
    createVisible || reordering,
    startupPreloadEnabled,
  );
  const markStartupLayout = useStartupScreenLayout('categories', status !== 'loading');

  return (
    <ScreenBackground>
      <SafeAreaView
        edges={['left', 'right', 'bottom']}
        style={styles.screen}
      >
        <View style={styles.toolbar}>
          <AppButton
            title={translations.categories.newCategory}
            rightSymbol="＋"
            nativeGlass
            disabled={reordering}
            onPress={() => {
              setEditingCategory(null);
              setCreateVisible(true);
            }}
          />

        </View>
        <View style={styles.tabs}>
          <ScreenTabs<EntryType>
            options={[
              {
                value: 'EXPENSE',
                label: translations.entries.expenses,
              },
              {
                value: 'INCOME',
                label: translations.entries.income,
              },
            ]}
            value={type}
            onChange={(next) => { if (!saving) { cancelReordering(); setType(next); } }}
          />
        </View>

        {reordering ? (
          <ReorderableList
            style={styles.screen}
            data={draftRows ?? categories}
            keyExtractor={(category) => category.syncId}
            contentContainerStyle={styles.content}
            dragEnabled={!saving && status === 'ready'}
            onReorder={({ from, to }) => moveCategory(from, to)}
            renderItem={({ item }) => <ReorderableCategoryCard category={item} />}
          />
        ) : <FlatList
          style={styles.screen}
          data={categories}
          keyExtractor={(category) => category.syncId}
          contentContainerStyle={styles.content}
          ListEmptyComponent={
            status === 'loading' ? (
              <ActivityIndicator
                accessibilityLabel={translations.common.loading}
                color={colors.textPrimary}
                style={styles.loading}
              />
            ) : (
              <Text
                style={[
                  styles.message,
                  { color: colors.textSecondary },
                ]}
              >
                {status === 'error'
                  ? translations.categories.loadCategoriesError
                  : translations.categories.noCategories}
              </Text>
            )
          }
          renderItem={({ item, index }) => (
            <CategoryCard
              onLayout={index === 0 ? markStartupLayout : undefined}
              category={item}
              onPress={() => {
                setEditingCategory(item);
                setCreateVisible(true);
              }}
            />
          )}
        />}
        {!categories.length && <StartupEmptyLayout onLayout={markStartupLayout} />}
        {(categories.length > 1 || reordering) && (
          <View style={styles.footer}>
            <AppButton
              title={reordering ? translations.common.finishReordering : translations.common.reorder}
              nativeGlass rightIcon={reordering ? 'check' : undefined} keepTitleCentered
              disabled={saving || status !== 'ready'} loading={saving}
              onPress={() => {
                if (reordering) void finishReordering();
                else beginReordering(categories);
              }}
            />
          </View>
        )}
        <FormScreen
          visible={createVisible}
          onBack={() => {
            if (!createVisible) {
              return;
            }

            setCreateVisible(false);
          }}
        >
          {createVisible && (
            <SafeAreaProvider style={{ backgroundColor: colors.background }}>
              <CategoryForm
                type={type}
                category={editingCategory ?? undefined}
                onSaved={() => setCreateVisible(false)}
                onCancel={() => setCreateVisible(false)}
              />
            </SafeAreaProvider>
          )}
        </FormScreen>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  footer: { paddingHorizontal: 20, paddingBottom: 12, paddingTop: 8 },
  screen: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    marginHorizontal: 20,
    marginTop: 12,
  },
  content: {
    padding: 20,
    gap: 4,
  },
  loading: {
    marginTop: 24,
  },
  message: {
    marginTop: 24,
    textAlign: 'center',
    fontSize: 16,
  },
    toolbar: {
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
});