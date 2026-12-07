import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Text, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { FormScreenProvider } from '@/components/form-screen';
import { AppButton } from '@/components/app-button';
import { AutomaticBudgetUpload } from '@/components/automatic-budget-upload';
import { BudgetAuthProvider, useBudgetAuth } from '@/components/budget-auth';
import { ProfileBudgetBootstrap } from '@/components/profile-budget-bootstrap';
import { ScreenBackground } from '@/components/screen-background';
import { StartupLayout } from '@/components/startup-layout';
import { initializeDatabase } from '@/database/initialize-database';
import { GroupDirectoryProvider } from '@/components/groups/group-directory';
import { LanguageProvider } from '@/i18n/language-provider';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <LanguageProvider>
        <BudgetAuthProvider>
          <ProfileBudget />
        </BudgetAuthProvider>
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
  useEffect(() => {
    if (failed) void SplashScreen.hideAsync().catch(() => undefined);
  }, [failed]);
  if (failed) {
    return (
      <ScreenBackground>
        <Text style={{ margin: 24 }}>{text.storageError}</Text>
        <AppButton title={text.retry} onPress={() => setFailed(false)} />
        <AppButton title={text.signOut} onPress={signOut} />
      </ScreenBackground>
    );
  }
  return (
    <SQLiteProvider databaseName={databaseName} options={profileDatabaseOptions} onInit={initializeDatabase} onError={() => setFailed(true)}>
      <ProfileBudgetBootstrap>
        <AutomaticBudgetUpload>
          <GroupDirectoryProvider><AppNavigation /></GroupDirectoryProvider>
        </AutomaticBudgetUpload>
      </ProfileBudgetBootstrap>
    </SQLiteProvider>
  );
}

function AppNavigation() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StartupLayout>
        <FormScreenProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(budget)" />
            <Stack.Screen name="summary-sources" options={{ gestureEnabled: false }} />
            <Stack.Screen name="form/[id]" options={{ gestureEnabled: false }} />
          </Stack>
        </FormScreenProvider>
      </StartupLayout>
    </ThemeProvider>
  );
}
