export const themeStorageKey = 'traffic-vision-theme'
export const themeOptions = ['light', 'dark', 'system']

export function isThemePreference(value) {
  return themeOptions.includes(value)
}

export function readThemePreference(storage) {
  try {
    const store = storage ?? window.localStorage
    const value = store.getItem(themeStorageKey)
    if (isThemePreference(value)) return value
    if (value !== null) store.removeItem(themeStorageKey)
  } catch {
    return 'dark'
  }
  return 'dark'
}

export function resolveTheme(preference, systemPrefersDark) {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light'
  return preference === 'light' ? 'light' : 'dark'
}
