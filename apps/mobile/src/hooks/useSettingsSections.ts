export interface SettingsSection {
  id: string;
  label: string;
  route: string;
}

/** Every entry leads to a real screen; nothing is a dead button. */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'notifications', label: 'notifications', route: '/notifications' },
  { id: 'privacy', label: 'privacy', route: '/security/privacy-model' },
  { id: 'security', label: 'security center', route: '/security' },
  { id: 'contacts', label: 'circle', route: '/(main)/circle' },
  { id: 'widgets', label: 'widgets', route: '/settings/widgets' },
  { id: 'audio', label: 'audio', route: '/settings/audio' },
  { id: 'storage', label: 'storage', route: '/settings/storage' },
];

export function useSettingsSections(): { sections: SettingsSection[] } {
  return { sections: SETTINGS_SECTIONS };
}