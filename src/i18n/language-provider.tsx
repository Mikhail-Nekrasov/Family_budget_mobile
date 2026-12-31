import { observeSettings, saveProfileLanguage } from '@/services/profile-settings';
import { setRequestLanguage } from '@/api/api-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { LanguageContext } from './language-context';
import { defaultLanguage, languages, type Language } from './languages';
import { preferredLanguage } from './preferred-language';

const LANGUAGE_STORAGE_KEY = 'settings.language';
const supported = Object.keys(languages) as Language[];

function deviceLanguage() {
  try {
    return preferredLanguage(supported, defaultLanguage, getLocales().map(locale => locale.languageTag));
  } catch {
    return defaultLanguage;
  }
}

export function LanguageProvider({ children }: PropsWithChildren) {
  const [language, update] = useState<Language | null>(null);
  const automatic = useRef(true);

  useEffect(() => {
    let active = true;
    let languageLoaded = false;
    function applyDeviceLanguage() {
      if (!active || !automatic.current) return;
      const code = deviceLanguage();
      setRequestLanguage(code);
      update(code);
    }
    function applyLanguage(saved: string | null) {
      if (!active) return;
      languageLoaded = true;
      if (saved && supported.includes(saved as Language)) {
        automatic.current = false;
        setRequestLanguage(saved);
        update(saved as Language);
      } else {
        automatic.current = true;
        applyDeviceLanguage();
      }
    }
    void AsyncStorage.getItem(LANGUAGE_STORAGE_KEY).catch(() => null).then(applyLanguage);
    const unsubscribe = observeSettings(value => applyLanguage(value.language));
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && languageLoaded) applyDeviceLanguage();
    });
    return () => {
      active = false;
      unsubscribe();
      subscription.remove();
    };
  }, []);

  function setLanguage(code: Language) {
    automatic.current = false;
    setRequestLanguage(code);
    update(code);
    void saveProfileLanguage(code).catch(() => {
      if (__DEV__) console.warn('Failed to save language setting');
    });
  }

  if (!language) return null;
  const { locale, messages } = languages[language];
  return (
    <LanguageContext value={{ language, setLanguage, locale, translations: messages }}>
      {children}
    </LanguageContext>
  );
}
