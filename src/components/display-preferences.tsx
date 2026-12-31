import { observeSettings, saveDisplay } from '@/services/profile-settings';
import { readDisplaySettings, type Preferences } from '@/utils/display-settings';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';

const key = 'settings.display';
const defaults = readDisplaySettings(null);

const DisplayContext = createContext<{
  settings: Preferences;
  change: <K extends keyof Preferences>(name: K, enabled: Preferences[K]) => void;
  saving: boolean;
  error: 'loadPreferencesError' | 'savePreferencesError' | null;
}>({ settings: defaults, change: () => undefined, saving: false, error: null });

export function useDisplayPreferences() {
  return useContext(DisplayContext);
}

export function DisplayProvider({ children }: PropsWithChildren) {
  const [settings, setSettings] = useState<Preferences | null>(null);
  const [error, setError] = useState<'loadPreferencesError' | 'savePreferencesError' | null>(null);
  const [saving, setSaving] = useState(false);
  const writingOrder = useRef(false);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then(readDisplaySettings).then(value => {
      if (active) setSettings(value);
    }).catch(() => {
      if (!active) return;
      setError('loadPreferencesError');
      setSettings(defaults);
    });
    const unsubscribe = observeSettings(value => {
      setSettings(value.display);
      setError(null);
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  function change<K extends keyof Preferences>(name: K, enabled: Preferences[K]) {
    // saveDisplay queues switch changes. Only guard repeated sector-order selections.
    const order = name === 'sectorOrder';
    if (!settings || (order && writingOrder.current)) return;
    if (order) {
      writingOrder.current = true;
      setSaving(true);
    }
    setError(null);
    void saveDisplay(name, enabled).catch(() => {
      setError('savePreferencesError');
    }).finally(() => {
      if (order) {
        writingOrder.current = false;
        setSaving(false);
      }
    });
  }

  if (!settings) return null;
  return (
    <DisplayContext.Provider value={{ settings, change, error, saving }}>
      {children}
    </DisplayContext.Provider>
  );
}
