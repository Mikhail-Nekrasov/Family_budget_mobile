import { useDisplayPreferences } from '@/components/display-preferences';
import { InfoMessage } from '@/components/info-message';
import { sectorOrders } from '@/utils/display-settings';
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

export default function SectorOrderScreen() {
  const { translations: { settings: labels } } = useLanguage();
  const display = useDisplayPreferences();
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
          <View style={styles.options}>
            {sectorOrders.map((code) => {
              const selected = display.settings.sectorOrder === code;

              return (
                <Pressable
                  key={code}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  disabled={display.saving}
                  onPress={() => display.change('sectorOrder', code)}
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
                    {labels[code]}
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
          {display.error && <InfoMessage tone="error">{labels[display.error]}</InfoMessage>}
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