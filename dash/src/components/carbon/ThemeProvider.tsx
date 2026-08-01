import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react'
import { GlobalTheme } from '@carbon/react'

export type CarbonTheme = 'white' | 'g100'
export type ThemeMode = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'spp-console-theme-mode'
const MODE_CYCLE: ThemeMode[] = ['system', 'light', 'dark']

interface ThemeContextValue {
  /** Resolved Carbon theme actually applied — always 'white' or 'g100'. */
  theme: CarbonTheme
  /** User's selected mode — 'system' follows the OS; 'light'/'dark' are explicit overrides. */
  mode: ThemeMode
  /** Advances mode to the next in the cycle: system → light → dark → system. */
  cycleMode: () => void
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'white',
  mode: 'system',
  cycleMode: () => {},
})

export function useCarbonTheme(): ThemeContextValue {
  return useContext(ThemeContext)
}

function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function loadStoredMode(): ThemeMode {
  const stored = localStorage.getItem(STORAGE_KEY)
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
}

function resolveTheme(mode: ThemeMode, systemIsDark: boolean): CarbonTheme {
    if (mode === 'light') return 'white'
    if (mode === 'dark') return 'g100'
    return systemIsDark ? 'g100' : 'white'
}

/**
 * Three-way theme control: 'system' follows the OS colour scheme (and stays
 * reactive to OS changes); 'light'/'dark' are explicit user overrides that
 * persist across reloads via localStorage and ignore OS changes until the
 * user cycles back to 'system'. Sets data-carbon-theme on <html> so the
 * SCSS theme zones in styles/carbon.scss flip every --cds-* custom property.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(loadStoredMode)
  const [systemIsDark, setSystemIsDark] = useState<boolean>(systemPrefersDark)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => setSystemIsDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const theme = resolveTheme(mode, systemIsDark)

  useEffect(() => {
    document.documentElement.setAttribute('data-carbon-theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, mode)
  }, [mode])

  const cycleMode = useCallback(() => {
    setMode((current) => MODE_CYCLE[(MODE_CYCLE.indexOf(current) + 1) % MODE_CYCLE.length])
  }, [])

  return (
    <ThemeContext.Provider value={{ theme, mode, cycleMode }}>
      <GlobalTheme theme={theme}>{children}</GlobalTheme>
    </ThemeContext.Provider>
  )
}
