import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { GlobalTheme } from '@carbon/react'

export type CarbonTheme = 'white' | 'g100'

const ThemeContext = createContext<CarbonTheme>('white')

export function useCarbonTheme(): CarbonTheme {
  return useContext(ThemeContext)
}

function systemTheme(): CarbonTheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'g100' : 'white'
}

/**
 * Follows the OS colour scheme: white (light) / g100 (dark).
 * Sets data-carbon-theme on <html> so the SCSS theme zones in
 * styles/carbon.scss flip every --cds-* custom property.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<CarbonTheme>(systemTheme)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => {
      setTheme(event.matches ? 'g100' : 'white')
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-carbon-theme', theme)
  }, [theme])

  return (
    <ThemeContext.Provider value={theme}>
      <GlobalTheme theme={theme}>{children}</GlobalTheme>
    </ThemeContext.Provider>
  )
}
