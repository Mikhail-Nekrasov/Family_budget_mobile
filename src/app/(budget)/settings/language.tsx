import { rememberMailLanguage } from '@/api/mail-language';
import { useBudgetAuth } from '@/components/budget-auth';
import { useThemeColors } from '@/hooks/use-theme-colors';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenBackground } from '@/components/screen-background';
import { useLanguage } from '@/hooks/use-language';
import { languages, type Language } from '@/i18n/languages';

const languageOptions = Object.keys(languages) as Language[];

export default function LanguageScreen() {
  const { language, setLanguage, translations } = useLanguage();
  const { user } = useBudgetAuth();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();

  return (
    <ScreenBackground>
      <SafeAreaView
        edges={['left', 'right']}
        style={[
          styles.screen,
        ]}
      >
        <ScrollView showsVerticalScrollIndicator={false}
          automaticallyAdjustsScrollIndicatorInsets={false}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {translations.settings.language}
          </Text>

          <View style={styles.options}>
            {languageOptions.map((code) => {
              const selected = language === code;

              return (
                <Pressable
                  key={code}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => {
                    setLanguage(code);
                    if (user) void rememberMailLanguage(user.userId, code).catch(() => undefined);
                  }}
                  style={[
                    styles.option,
                    {
                      backgroundColor: colors.surface,
                      borderColor: selected
                        ? colors.accent
                        : colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.label, { color: colors.textPrimary }]}>
                    {languages[code].messages.settings.languageName}
                  </Text>

                  <View
                    style={[
                      styles.radio,
                      {
                        borderColor: selected
                          ? colors.accent
                          : colors.border,
                      },
                    ]}
                  >
                    {selected && (
                      <View
                        style={[
                          styles.radioDot,
                          { backgroundColor: colors.accent },
                        ]}
                      />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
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
    gap: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  options: {
    gap: 10,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    minHeight: 56,
    borderWidth: 1,
    borderRadius: 16,
  },
  label: {
    flex: 1,
    fontSize: 16,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});