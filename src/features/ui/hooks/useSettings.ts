import { useEffect, useState } from 'react';
import { DEFAULT_SETTINGS, getSettings, settingsItem, withDefaults, type Settings } from '@/shared/config';

export function useSettings(): Settings {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    void getSettings().then(setSettings);
    return settingsItem.watch((v) => setSettings(withDefaults(v)));
  }, []);
  return settings;
}
