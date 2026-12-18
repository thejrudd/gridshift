import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Service worker registration lives in src/hooks/useServiceWorkerUpdate.js
// (prompt mode: the update banner in App asks before activating a new build).
if (!import.meta.env.PROD) {
  navigator.serviceWorker?.getRegistrations?.().then(registrations => {
    registrations.forEach(registration => registration.unregister());
  });
}
import './index.css'
import './minimal.css'
import { installPressFeedback } from './utils/pressFeedback.js'
import { installTitleTooltips } from './utils/titleTooltips.js'
import App from './App.jsx'
import { ThemeProvider } from './context/ThemeProvider.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { applyDisplaySize, readDisplaySize } from './utils/displayPreferences.js'

applyDisplaySize(readDisplaySize())
const removePressFeedback = installPressFeedback()
if (import.meta.hot) import.meta.hot.dispose(removePressFeedback)
const removeTitleTooltips = installTitleTooltips()
if (import.meta.hot) import.meta.hot.dispose(removeTitleTooltips)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
)
