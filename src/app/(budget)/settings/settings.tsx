import { useThemeColors } from '@/hooks/use-theme-colors';
import { useRouter } from 'expo-router';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { ScreenBackground } from '@/components/screen-background';
import { StartupEmptyLayout, useStartupScreenLayout } from '@/components/startup-layout';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { usePrimaryCurrencyPreference } from '@/hooks/use-primary-currency-preference';
import { CURRENCY_SYMBOLS } from '@/constants/currencies';
import { useLanguage } from '@/hooks/use-language';

export default function SettingsScreen() {
  const router = useRouter();
  const { signOut, busy, error, text, user, needsSignIn, reauthenticate } = useBudgetAuth();
  const { locale, translations } = useLanguage();
  const sync = useBudgetSyncStatus();
  const canRefresh = ['waiting', 'synced', 'pending', 'retrying'].includes(sync.phase)
    || (sync.phase === 'conflict' && sync.conflicts.length === 0);
  const syncLabel = needsSignIn ? text.signInAgain : translations.synchronization.status[sync.phase];
  const checkedAt = sync.checkedAt === null ? null : new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(sync.checkedAt);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { currency: primaryCurrency, status } = usePrimaryCurrencyPreference();
  const preferencesError = status === 'error';
  const markStartupLayout = useStartupScreenLayout('settings', status !== 'loading');

  return (
    <ScreenBackground>
      <SafeAreaView
        edges={['left', 'right']}
        style={styles.screen}
      >
        <ScrollView showsVerticalScrollIndicator={false}
          automaticallyAdjustsScrollIndicatorInsets={false}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/settings/language')}
            style={({ pressed }) => [
              styles.setting,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.label,
                { color: colors.textPrimary },
              ]}
            >
              {translations.settings.language}
            </Text>

            <Text
              style={[
                styles.value,
                { color: colors.textSecondary },
              ]}
            >
              {translations.settings.languageName}
            </Text>

            <Text
              accessible={false}
              style={[
                styles.arrow,
                { color: colors.textSecondary },
              ]}
            >
              ›
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push('/settings/primary-currency')
            }
            style={({ pressed }) => [
              styles.setting,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.label,
                { color: colors.textPrimary },
              ]}
            >
              {translations.settings.primaryCurrency}
            </Text>

            <Text
              style={[
                styles.value,
                { color: colors.textSecondary },
              ]}
            >
              {primaryCurrency
                ? `${primaryCurrency} · ${CURRENCY_SYMBOLS[primaryCurrency]}`
                : preferencesError
                  ? '—'
                  : translations.common.loading}
            </Text>

            <Text
              accessible={false}
              style={[
                styles.arrow,
                { color: colors.textSecondary },
              ]}
            >
              ›
            </Text>
          </Pressable>

          {preferencesError && (
            <Text style={{ color: colors.textPrimary }}>
              {translations.settings.loadPreferencesError}
            </Text>
          )}
          {user && (
            <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>
              {syncLabel}{checkedAt ? ` · ${checkedAt}` : ''}
            </Text>
          )}
          {user && !needsSignIn && (
            <Pressable accessibilityRole="button"
              onPress={() => router.push('/settings/synchronization')}
              style={({ pressed }) => [styles.setting, {
                backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.75 : 1,
              }]}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>{translations.synchronization.page.title}</Text>
              {sync.conflicts.length > 0 && <Text style={[styles.value, { color: colors.textSecondary }]}>
                {sync.conflicts.length}
              </Text>}
              <Text accessible={false} style={[styles.arrow, { color: colors.textSecondary }]}>›</Text>
            </Pressable>
          )}
          {user && !needsSignIn && (
            <AppButton nativeGlass title={translations.settings.refreshFromServer} onPress={sync.refresh} disabled={busy || !canRefresh} />
          )}
          {needsSignIn && (
            <AppButton title={text.signInAgain} onPress={reauthenticate} disabled={busy} />
          )}
          {error && <Text style={{ color: colors.textPrimary }}>{error}</Text>}
          <View style={styles.signOut}>
            {user && <Text style={{ color: colors.textSecondary }}>{text.signedInAs}: {user.username}</Text>}
            <AppButton nativeGlass title={text.signOut} onPress={signOut} disabled={busy} />
          </View>
        </ScrollView>
        <StartupEmptyLayout onLayout={markStartupLayout} />
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  signOut: { marginTop: 'auto', paddingTop: 24, gap: 12 },
  content: {
    flexGrow: 1,
    padding: 20,
    gap: 12,
  },
  setting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: 16,
  },
  label: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
  },
  value: {
    fontSize: 16,
  },
  arrow: {
    fontSize: 26,
    lineHeight: 30,
  },
});