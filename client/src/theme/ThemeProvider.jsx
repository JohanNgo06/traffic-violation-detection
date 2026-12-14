import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isThemePreference, readThemePreference, resolveTheme, themeStorageKey } from './themePreferences.js'
import { ThemeContext } from './themeContext.js'

function applyTheme(preference, systemPrefersDark) {
  document.documentElement.dataset.theme = resolveTheme(preference, systemPrefersDark)
}

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(readThemePreference)
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  const systemDarkRef = useRef(systemPrefersDark)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = event => {
      systemDarkRef.current = event.matches
      setSystemPrefersDark(event.matches)
      if (preference === 'system') applyTheme(preference, event.matches)
    }
    const updateStoredTheme = event => {
      if (event.key !== themeStorageKey && event.key !== null) return
      const next = readThemePreference()
      setPreference(next)
      applyTheme(next, systemDarkRef.current)
    }

    media.addEventListener('change', updateSystemTheme)
    window.addEventListener('storage', updateStoredTheme)
    applyTheme(preference, systemDarkRef.current)
    return () => {
      media.removeEventListener('change', updateSystemTheme)
      window.removeEventListener('storage', updateStoredTheme)
    }
  }, [preference])

  const selectTheme = useCallback(next => {
    if (!isThemePreference(next)) return
    setPreference(next)
    applyTheme(next, systemDarkRef.current)
    try {
      window.localStorage.setItem(themeStorageKey, next)
    } catch (error) {
      console.error('Unable to persist the Traffic Vision theme preference.', error)
    }
  }, [])

  const value = useMemo(() => ({
    preference,
    resolvedTheme: resolveTheme(preference, systemPrefersDark),
    setTheme: selectTheme,
  }), [preference, selectTheme, systemPrefersDark])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
