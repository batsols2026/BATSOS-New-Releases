import { useEffect, useState } from 'react';

// Store settings, refreshed whenever Settings saves.
export function useStoreSettings() {
  const [settings, setSettings] = useState(null);
  useEffect(() => {
    const load = () => window.api?.getStoreSettings?.().then(setSettings).catch(() => {});
    load();
    window.addEventListener('store-settings-changed', load);
    return () => window.removeEventListener('store-settings-changed', load);
  }, []);
  return settings;
}
