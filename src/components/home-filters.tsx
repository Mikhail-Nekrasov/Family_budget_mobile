import { resetCaption } from '@/utils/entry-search';
import { InfoMessage } from '@/components/info-message';
import { useBudgetAuth } from '@/components/budget-auth';
import { IconBadge } from '@/components/icons/icon-badge';
import { OperationAuthorBadge } from '@/components/groups/operation-author-badge';
import { ActionIcon } from '@/components/icons/action-icon';
import type { Account } from '@/models/account';
import { getCurrencySymbol } from '@/utils/format-money';
import { currencyFractionDigits } from '@/utils/money';
import { FormScreen } from '@/components/form-screen';
import { AppButton } from '@/components/app-button';
import { FormHeader } from '@/components/form-header';
import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { playSelectionFeedback } from '@/utils/haptic-feedback';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type Option = { id: string; name: string; iconKey?: string; iconColor?: string | null; account?: Account };

export function accountFilterOption(account: Account): Option {
  return { id: account.syncId, name: account.name, iconKey: account.iconKey, iconColor: account.iconColor, account };
}
type PeriodFilter = { label: string; active: boolean; onPress: () => void; onReset: () => void };

type Props = {
  accountIds: string[];
  categoryIds?: string[];
  onAccountsChange: (ids: string[]) => void;
  onCategoriesChange?: (ids: string[]) => void;
  accountOptions: Option[];
  searchField?: ReactNode;
  onFilterHeight?: (height: number) => void;
  searchLabels?: (string | false)[];
  resetSearch?: () => void;
  compactReset?: boolean;
  renderAccountTrigger?: (open: () => void) => ReactNode;
  categoryOptions?: Option[];
  periodFilter?: PeriodFilter;
  palette: { card: string; text: string; muted: string; accent: string; line: string };
};

export function HomeFilters({
  accountIds,
  categoryIds = [],
  onAccountsChange,
  onCategoriesChange,
  accountOptions,
  searchField, onFilterHeight, searchLabels = [], resetSearch,
  compactReset = false,
  renderAccountTrigger,
  categoryOptions = [],
  periodFilter,
  palette,
}: Props) {
  const { user } = useBudgetAuth();
  const { locale, translations } = useLanguage();
  const [active, setActive] = useState<'accounts' | 'categories' | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const options = active === 'accounts'
    ? accountOptions
    : categoryOptions;

  function openFilter(kind: 'accounts' | 'categories') {
    setDraft([...(kind === 'accounts' ? accountIds : categoryIds)]);
    setActive(kind);
  }

  function toggle(id: string) {
    playSelectionFeedback();
    setDraft((current) => current.includes(id)
      ? current.filter((value) => value !== id)
      : [...current, id]);
  }

  function apply() {
    if (active === 'accounts') onAccountsChange(draft);
    if (active === 'categories') onCategoriesChange?.(draft);
    setActive(null);
  }

  return (
    <>
      {renderAccountTrigger ? renderAccountTrigger(() => openFilter('accounts')) : (
        <>
          <View style={styles.row}
            onLayout={onFilterHeight ? event => onFilterHeight(event.nativeEvent.layout.height) : undefined}>
            <Pressable accessibilityRole="button" onPress={() => openFilter('accounts')}
              style={[styles.chip, { backgroundColor: palette.card, borderColor: accountIds.length ? palette.accent : palette.line }]}>
              <Text style={{ color: palette.text }}>
                {accountIds.length
                  ? translations.filters.selectedAccounts(accountIds.length)
                  : translations.filters.allAccounts} ▾
              </Text>
            </Pressable>
            {periodFilter ? (
              <Pressable
                accessibilityRole="button"
                onPress={periodFilter.onPress}
                style={[
                  styles.chip,
                  { backgroundColor: palette.card, borderColor: periodFilter.active ? palette.accent : palette.line },
                ]}
              >
                <Text numberOfLines={1} style={{ color: palette.text }}>{periodFilter.label} ▾</Text>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" onPress={() => openFilter('categories')}
                style={[styles.chip, { backgroundColor: palette.card, borderColor: categoryIds.length ? palette.accent : palette.line }]}>
                <Text style={{ color: palette.text }}>
                  {categoryIds.length
                    ? translations.filters.selectedCategories(categoryIds.length)
                    : translations.filters.allCategories} ▾
                </Text>
              </Pressable>
            )}
          </View>
        </>
      )}
      {searchField}
      {!compactReset && (resetSearch || accountIds.length > 0 || categoryIds.length > 0 || periodFilter?.active) && (
        <Pressable accessibilityRole="button" style={[styles.chip, styles.reset, { backgroundColor: palette.card, borderColor: palette.line }]} onPress={() => { onAccountsChange([]); onCategoriesChange?.([]); periodFilter?.onReset(); resetSearch?.(); }}>
          <Text style={{ color: palette.accent, textAlign: 'center' }}>{resetCaption(translations.filters.resetFilters, [
            accountIds.length > 0 && translations.navigation.accounts,
            categoryIds.length > 0 && translations.navigation.categories,
            periodFilter?.active && translations.periods.periodTitle,
            ...searchLabels,
          ])}</Text>
        </Pressable>
      )}
      <FormScreen visible={active !== null} onBack={() => setActive(null)}>
        <ScreenBackground>
          <FormHeader
            title={active === 'accounts' ? translations.navigation.accounts : translations.navigation.categories}
            disabled={false}
            onBack={() => setActive(null)}
          />
          <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.filterScreen}>
            <InfoMessage>{translations.filters.filterHint}</InfoMessage>
            <View style={styles.bulkActions}>
              <View style={styles.bulkAction}><AppButton title={translations.filters.selectAll} compact nativeGlass
                onPress={() => setDraft(options.map(({ id }) => id))} /></View>
              <View style={styles.bulkAction}><AppButton title={translations.filters.clearAll} compact nativeGlass
                onPress={() => setDraft([])} /></View>
            </View>
            <ScrollView style={styles.options} contentContainerStyle={styles.cards}>
              {options.map((option) => {
                const checked = draft.includes(option.id);
                const account = option.account;
                const digits = account ? currencyFractionDigits(account.currencyCode) : 0;
                const foreign = account?.ownerId != null && String(account.ownerId) !== user?.userId;
                return (
                  <Pressable key={option.id} accessibilityRole="checkbox" accessibilityState={{ checked }}
                    onPress={() => toggle(option.id)} style={({ pressed }) => [styles.option, {
                      backgroundColor: palette.card, borderColor: checked ? palette.accent : palette.line,
                      opacity: pressed ? 0.75 : 1,
                    }]}>
                    {option.iconKey && <View>
                      <IconBadge kind={active === 'accounts' ? 'account' : 'category'} iconKey={option.iconKey}
                        color={option.iconColor ?? palette.line} size={38} />
                      {foreign && <OperationAuthorBadge id={account.ownerId} name={account.ownerUsername} />}
                    </View>}
                    <Text style={[styles.optionName, { color: palette.text }]} numberOfLines={2}>{option.name}</Text>
                    {foreign && account.ownerUsername && <Text style={[styles.owner, { color: palette.muted }]}
                      numberOfLines={2}>{account.ownerUsername}</Text>}
                    {account && <View style={styles.optionBalance}>
                      <Text style={{ color: palette.text, flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {account.balanceVisible === false ? `****** ${getCurrencySymbol(account.currencyCode)}` : new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(account.balanceMinor / 10 ** digits)}
                      </Text>
                      <Text style={{ color: palette.muted }}>{account.currencyCode}</Text>
                    </View>}
                    <View style={[styles.checkbox, { borderColor: checked ? palette.accent : palette.line }]}>
                      {checked && <ActionIcon name="check" color={palette.accent} size={16} />}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
            <AppButton title={translations.common.apply} rightIcon="check" nativeGlass onPress={apply} />
          </SafeAreaView>
        </ScreenBackground>
      </FormScreen>
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 8
  },
  chip: { flex: 1, borderWidth: 1, borderRadius: 20, minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  reset: { flex: 0, marginTop: 8, paddingHorizontal: 18, paddingVertical: 10 },
  filterScreen: { flex: 1, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  options: { marginVertical: 12 },
  bulkActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  bulkAction: { flex: 1 },
  cards: { gap: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 62, paddingHorizontal: 12,
    paddingVertical: 8, borderRadius: 16, borderWidth: 1 },
  optionName: { flex: 1 },
  owner: { maxWidth: '22%', flexShrink: 1, fontSize: 13 },
  optionBalance: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '38%' },
  checkbox: { width: 23, height: 23, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
