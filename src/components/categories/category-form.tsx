import { showAlert } from '@/components/show-alert';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { FormHeader } from '@/components/form-header';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { CategoryIcon } from '@/components/categories/category-icon';
import { CompactIconSelect } from '@/components/compact-icon-select';
import { FieldError } from '@/components/field-error';
import type { IconSelectPage } from '@/components/icon-option-pager';
import { IconColorSelect } from '@/components/icons/icon-color-select';
import { ScreenBackground } from '@/components/screen-background';
import { CATEGORY_ICON_SECTIONS } from '@/constants/category-icon-catalog';
import {
  getOtherCategoryIconKey,
} from '@/constants/category-icons';
import { DEFAULT_CATEGORIES } from '@/constants/default-categories';
import { defaultCategoryIconColor } from '@/constants/icon-colors';
import { useFormErrors } from '@/hooks/use-form-errors';
import { useLanguage } from '@/hooks/use-language';
import type { Category } from '@/models/category';
import type { EntryType } from '@/models/entry-type';
import {
  canDeleteLocalCategory,
  CategoryInUseError,
  createCategory,
  deleteLocalCategory,
  updateCategory,
} from '@/repositories/category-repository';
import { getCategoryName } from '@/utils/category-name';
import { playCompletionFeedback } from '@/utils/haptic-feedback';

type CategoryFormProps = {
  type: EntryType;
  category?: Category;
  onSaved: (category: Category) => void;
  onCancel: () => void;
};

export function CategoryForm({
  type,
  category,
  onSaved,
  onCancel,
}: CategoryFormProps) {
  const bottomInset = useSafeAreaInsets().bottom;
  const database = useSQLiteContext();
  const { translations, language } = useLanguage();

  const [name, setName] = useState(() => category ? getCategoryName(category, language) : '');

  const nameRef = useRef<ComponentRef<typeof TextInput>>(null);

  const {
    errors,
    clearError,
    showFieldError,
    showFormError,
  } = useFormErrors<'name'>();

  const [iconKey, setIconKey] = useState<string>(
    category?.iconKey ?? getOtherCategoryIconKey(type),
  );

  const groupTypes: readonly EntryType[] = type === 'INCOME'
    ? ['INCOME', 'EXPENSE']
    : ['EXPENSE', 'INCOME'];
  const defaultGroups = groupTypes.map((groupType) => ({
    id: groupType,
    title: groupType === 'INCOME' ? translations.entries.income : translations.entries.expenses,
    options: DEFAULT_CATEGORIES
      .filter((definition) => definition.type === groupType)
      .sort((first, second) => first.sortOrder - second.sortOrder)
      .map(({ iconKey: key }) => ({
        value: key,
        label: translations.icons.categoryIcons[key],
      })),
  }));
  const extraIconPages = CATEGORY_ICON_SECTIONS.map((section) => ({
    id: section.id,
    title: translations.icons.sections[section.id],
    options: section.icons.map((icon) => ({
      value: icon.key,
      label: translations.icons.extraLabels[icon.key],
    })),
  }));
  const iconPages: IconSelectPage[] = [
    ...extraIconPages,
    {
      id: 'defaults',
      title: translations.icons.defaultCategoryIcons,
      groups: defaultGroups,
    },
  ];
  const iconOptions = [
    ...defaultGroups.flatMap((group) => group.options),
    ...extraIconPages.flatMap((page) => page.options),
  ];

  const [iconColor, setIconColor] = useState(
    category
      ? category.iconColor
      : defaultCategoryIconColor(null, type === 'INCOME'),
  );
  const [pendingAction, setPendingAction] =
    useState<'save' | 'delete' | null>(null);
  const saving = pendingAction !== null;
  const savingRef = useRef(false);

  const [canDelete, setCanDelete] = useState<boolean | null>(null);

  useEffect(() => {
    if (!category) {
      return;
    }
    let active = true;
    canDeleteLocalCategory(database, category.syncId)
      .then((allowed) => {
        if (active) {
          setCanDelete(allowed);
        }
      })
      .catch(() => { if (__DEV__) console.warn('Failed to check category usage'); });
    return () => { active = false; };
  }, [database, category]);
  const colors = useThemeColors();

  const palette = {
        card: colors.surface,
        text: colors.textPrimary,
        muted: colors.textSecondary,
        border: colors.border,
        error: colors.danger,
      };

  async function saveCategory() {
    if (savingRef.current) {
      return;
    }

    if (name.trim().length === 0) {
      showFieldError(
        'name',
        translations.categories.categoryNameRequired,
        nameRef,
      );
      return;
    }

    savingRef.current = true;
    setPendingAction('save');

    let savedCategory: Category;

    try {
      if (category && name.trim() !== getCategoryName(category, language)) {
        const approved = await new Promise<boolean>((resolve) => {
          showAlert(
            '',
            category.defaultKey === null
              ? translations.categories.categoryRenameWarning
              : translations.categories.categoryRenameLocalizedWarning,
            [
              { text: translations.common.cancel, style: 'cancel', onPress: () => resolve(false) },
              { text: translations.common.confirmAction, onPress: () => resolve(true) },
            ],
            { cancelable: false },
          );
        });
        if (!approved) {
          return;
        }
      }
      savedCategory = category
        ? await updateCategory(database, category.syncId, {
            name,
            iconKey,
            iconColor,
            language,
          })
        : await createCategory(database, {
            name,
            type,
            iconKey,
            iconColor,
          });
    } catch {
      if (__DEV__) console.warn('Failed to save category');

      showFormError(translations.categories.saveCategoryError);
      return;
    } finally {
      savingRef.current = false;
      setPendingAction(null);
    }

    playCompletionFeedback();
    onSaved(savedCategory);
  }

  async function removeCategory() {
    if (!category || savingRef.current) {
      return;
    }
    savingRef.current = true;
    setPendingAction('delete');
    try {
      await deleteLocalCategory(database, category.syncId);
    } catch (error) {
      if (__DEV__) console.warn('Failed to delete category');
      if (error instanceof CategoryInUseError) {
        setCanDelete(false);
        showFormError(translations.categories.categoryInUse);
      } else {
        showFormError(translations.categories.deleteCategoryError);
      }
      return;
    } finally {
      savingRef.current = false;
      setPendingAction(null);
    }

    playCompletionFeedback();
    onCancel();
  }

  function confirmDelete() {
    if (canDelete !== true || savingRef.current) {
      return;
    }
    showAlert(translations.categories.categoryDeleteConfirmation, undefined, [
      { text: translations.common.cancel, style: 'cancel' },
      {
        text: translations.common.confirmAction,
        style: 'destructive',
        onPress: () => void removeCategory(),
      },
    ]);
  }

  return (
    <ScreenBackground>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
        <FormHeader title={category ? translations.categories.editCategory : translations.categories.newCategory} onBack={onCancel} disabled={saving} />
        <KeyboardAvoidingView
          style={styles.screen}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            style={styles.screen}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >

            <View style={[styles.type, !category && { backgroundColor: palette.card, borderRadius: 10,
              paddingHorizontal: 8, paddingVertical: 4 }]}>
              <Text style={{ fontSize: 16, color: category ? palette.muted : palette.text }}>
                {type === 'EXPENSE' ? translations.entries.expenses : translations.entries.income}
              </Text>
            </View>

            <Text
              style={[
                styles.label,
                { color: palette.text },
              ]}
            >
              {translations.categories.categoryName}
            </Text>

            <TextInput
              ref={nameRef}
              accessibilityLabel={translations.categories.categoryName}
              value={name}
              onChangeText={(text) => {
                setName(text);
                clearError('name');
              }}
              maxLength={255}
              editable={!saving}
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              style={[
                styles.input,
                {
                  color: palette.text,
                  backgroundColor: palette.card,
                  borderColor: errors.name
                    ? palette.error
                    : palette.border,
                },
              ]}
            />

            <FieldError message={errors.name} />

            {category && (
              <Text style={[styles.hint, { color: palette.muted }]}>
                {category.defaultKey === null
                  ? translations.categories.categoryCustomNameHint
                  : translations.categories.categoryLocalNameHint}
              </Text>
            )}

            <Text
              style={[
                styles.label,
                { color: palette.text },
              ]}
            >
              {translations.icons.categoryIcon}
            </Text>

            <CompactIconSelect
              title={translations.icons.categoryIcon}
              options={iconOptions}
              pages={iconPages}
              value={iconKey}
              onChange={setIconKey}
              disabled={saving}
              renderIcon={(key, color, size) => (
                <CategoryIcon
                  iconKey={key}
                  color={color}
                  size={size}
                />
              )}
              colorSelectedOnly
              getIconBackgroundColor={() => iconColor}
            />

            <IconColorSelect
              palette="category"
              value={iconColor}
              onChange={setIconColor}
              disabled={saving}
            />

          </ScrollView>
        </KeyboardAvoidingView>
          <View style={[styles.actions, { marginBottom: -Math.min(24, bottomInset) }]}>
            <AppButton
              title={pendingAction === 'save' ? translations.common.saving : translations.common.save}
              variant="primary"
              rightIcon="check"
              loading={pendingAction === 'save'}
              disabled={saving}
              nativeGlass
              onPress={() => void saveCategory()}
            />

            {category && (
              <>
                <AppButton
                  title={translations.categories.deleteCategory}
                  rightIcon="delete"
                  loading={pendingAction === 'delete'}
                  nativeGlass
                  variant="danger"
                  disabled={saving || canDelete !== true}
                  onPress={confirmDelete}
                />
                {canDelete === false && (
                  <Text style={[styles.hint, { color: palette.muted }]}>
                    {translations.categories.categoryInUse}
                  </Text>
                )}
              </>
            )}

            <AppButton
              title={translations.common.cancel}
              rightIcon="cancel"
              nativeGlass
              disabled={saving}
              onPress={onCancel}
            />
          </View>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 20,
    gap: 12,
  },
  type: {
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
  },
  hint: {
    fontSize: 13,
  },
  actions: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 12,
  },
});