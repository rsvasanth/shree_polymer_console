import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/carbon.scss'
import '@carbon/charts-react/styles.css'
import App from './App.tsx'
import { ThemeProvider } from './components/carbon/ThemeProvider'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
)
