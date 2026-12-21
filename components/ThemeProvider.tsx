'use client'

import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react'

type Theme = 'light' | 'dark'

interface ThemeContextValue {
  theme: Theme
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

const STORAGE_KEY = 'eagleview-theme'

// useLayoutEffect warns during server rendering; fall back to useEffect there.
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // The first render always matches the server ('light'). The inline script in layout.tsx has
  // already put the right class on <html>, so the page paints in the correct theme, and state
  // is synced from that class before the first paint. This keeps hydration clean for dark-mode
  // visitors and means a visitor who never toggles keeps following the system setting.
  const [theme, setTheme] = useState<Theme>('light')

  useIsoLayoutEffect(() => {
    setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  }, [])

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.classList.toggle('dark', next === 'dark')
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* storage unavailable */ }
    setTheme(next)
  }

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider')
  return ctx
}
