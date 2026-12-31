import { DisplayProvider } from '@/components/display-preferences';
import { InfoMessage } from '@/components/info-message';
import { PhotoProvider } from '@/components/groups/avatar-photos';
import { PrivacyGate } from "@/components/budget-privacy";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { FormScreenProvider } from '@/components/form-screen';
import { AppButton } from '@/components/app-button';
import { AutomaticBudgetUpload } from '@/components/automatic-budget-upload';
import { BudgetAuthProvider, useBudgetAuth } from '@/components/budget-auth';
import { ProfileBudgetBootstrap } from '@/components/profile-budget-bootstrap';
import { ScreenBackground } from '@/components/screen-background';
import { StartupLayout, type StartupPhase } from '@/components/startup-layout';
import { initializeDatabase } from '@/database/initialize-database';
import { GroupDirectoryProvider } from '@/components/groups/group-directory';
import { LanguageProvider } from '@/i18n/language-provider';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <LanguageProvider>
        <DisplayProvider>
          <PrivacyGate><BudgetAuthProvider>
            <ProfileBudget />
          </BudgetAuthProvider></PrivacyGate>
        </DisplayProvider>
      </LanguageProvider>
    </GestureHandlerRootView>
  );
}

function ProfileBudget() {
  const { databaseName } = useBudgetAuth();
  return databaseName ? <ProfileDatabase key={databaseName} databaseName={databaseName} /> : null;
}

const profileDatabaseOptions = { enableChangeListener: true };

function ProfileDatabase({ databaseName }: { databaseName: string }) {
  const { text, signOut } = useBudgetAuth();
  const [failed, setFailed] = useState(false);
  const [phase, setPhase] = useState<StartupPhase>('loading');
  useEffect(() => {
    if (failed) void SplashScreen.hideAsync().catch(() => undefined);
  }, [failed]);
  if (failed) {
    return (
      <ScreenBackground>
        <InfoMessage style={{ margin: 24 }} tone="error">{text.storageError}</InfoMessage>
        <AppButton title={text.retry} onPress={() => setFailed(false)} />
        <AppButton title={text.signOut} onPress={signOut} />
      </ScreenBackground>
    );
  }
  return (
    <StartupLayout phase={phase}>
      <SQLiteProvider databaseName={databaseName} options={profileDatabaseOptions} onInit={initializeDatabase} onError={() => setFailed(true)}>
        <ProfileBudgetBootstrap onPhaseChange={setPhase}>
          <AutomaticBudgetUpload>
            <GroupDirectoryProvider><PhotoProvider><AppNavigation /></PhotoProvider></GroupDirectoryProvider>
          </AutomaticBudgetUpload>
        </ProfileBudgetBootstrap>
      </SQLiteProvider>
    </StartupLayout>
  );
}

function AppNavigation() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <FormScreenProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(budget)" />
          <Stack.Screen name="group-invitations" options={{ gestureEnabled: false }} />
          <Stack.Screen name="summary-sources" options={{ gestureEnabled: false }} />
          <Stack.Screen name="form/[id]" options={{ gestureEnabled: false }} />
        </Stack>
      </FormScreenProvider>
    </ThemeProvider>
  );
}
