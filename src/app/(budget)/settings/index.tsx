import { useDisplayPreferences } from '@/components/display-preferences';
import { InfoMessage } from '@/components/info-message';
import { useOffline } from '@/hooks/use-offline';
import { syncMessage } from '@/utils/message-tone';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useRouter } from 'expo-router';
import {
  Pressable,
  ScrollView,
  View,
  StyleSheet,
  Text,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/app-button';
import { useBudgetAuth } from '@/components/budget-auth';
import { ScreenBackground } from '@/components/screen-background';
import { StartupEmptyLayout, useStartupScreenLayout } from '@/components/startup-layout';
import { canRefreshBudget } from '@/services/budget-upload-scheduler';
import { useBudgetSyncStatus } from '@/hooks/use-budget-download-revision';
import { usePrimaryCurrencyPreference } from '@/hooks/use-primary-currency-preference';
import { CURRENCY_SYMBOLS } from '@/constants/currencies';
import { useLanguage } from '@/hooks/use-language';

export default function SettingsScreen() {
  const router = useRouter();
  const { busy, error, text, user, needsSignIn, reauthenticate } = useBudgetAuth();
  const { locale, translations } = useLanguage();
  const { settings } = useDisplayPreferences();
  const sync = useBudgetSyncStatus();
  const statusText = translations.synchronization.status;
  const message = syncMessage(sync.phase, useOffline(), needsSignIn);
  const syncLabel = needsSignIn ? text.signInAgain : sync.phase === 'synced' ? ''
    : statusText[message.disconnected ? 'offline' : sync.phase];
  const checkedAt = sync.checkedAt === null ? null : new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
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
          <Pressable accessibilityRole="button" onPress={() => router.push("/settings/account")}
            style={[styles.setting, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.label, {color:colors.textPrimary}]}>{translations.security.account}</Text>
            <Text numberOfLines={1} style={[styles.value, {color:colors.textSecondary, maxWidth: '55%'}]}>{user?.username}</Text>
            <Text accessible={false} style={[styles.arrow, { color: colors.textSecondary }]}>›</Text>
          </Pressable>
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
              {translations.settings.languageValue}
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

          <Pressable accessibilityRole="button" onPress={() => router.push('/settings/appearance')}
            style={({ pressed }) => [styles.setting, {
              backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.75 : 1,
            }]}>
            <Text style={[styles.label, { color: colors.textPrimary }]}>{translations.settings.appearance}</Text>
            <Text style={[styles.value, { color: colors.textSecondary, maxWidth: '55%', textAlign: 'right' }]}>
              {settings.plainBackground ? translations.settings.plainBackground.toLowerCase() : translations.settings.patternValue}
            </Text>
            <Text accessible={false} style={[styles.arrow, { color: colors.textSecondary }]}>›</Text>
          </Pressable>
          {preferencesError && (
            <InfoMessage tone="error">
              {translations.settings.loadPreferencesError}
            </InfoMessage>
          )}
          {user && !needsSignIn && (
            <Pressable accessibilityRole="button"
              onPress={() => router.push('/settings/synchronization')}
              style={({ pressed }) => [styles.setting, {
                backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.75 : 1,
              }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.label, { color: colors.textPrimary }]}>{translations.synchronization.page.title}</Text>
              {sync.phase === 'synced' && (
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.value, { color: colors.textSecondary, maxWidth: '47%', flexShrink: 1 }]}>
                  {checkedAt ? translations.settings.updatedAt(checkedAt) : statusText.synced}
                </Text>
              )}
              {sync.conflicts.length > 0 && <Text style={[styles.value, { color: colors.textSecondary }]}>
                {sync.conflicts.length}
              </Text>}
              <Text accessible={false} style={[styles.arrow, { color: colors.textSecondary }]}>›</Text>
            </Pressable>
          )}
          {user && (
            <InfoMessage tone={message.tone} subdued={message.tone === 'info'}
              reserve={[...Object.values(statusText), text.signInAgain]}>
              {syncLabel}
            </InfoMessage>
          )}
          {user && !needsSignIn && (
            <AppButton nativeGlass rightIcon="refreshClockwise" spinIcon loading={sync.manualRefreshing}
              title={translations.settings.refreshFromServer} onPress={() => { void sync.refreshFromServer(); }} disabled={busy || !canRefreshBudget(sync)} />
          )}
          {needsSignIn && (
            <AppButton title={text.signInAgain} onPress={reauthenticate} disabled={busy} />
          )}
          {error && <InfoMessage tone={error === text.offline ? 'info' : 'error'}>{error}</InfoMessage>}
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