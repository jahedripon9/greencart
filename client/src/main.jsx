import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { BrowserRouter } from 'react-router-dom'
import { AppContextProvider } from './context/AppContext.jsx'
import { ClerkProvider, CLERK_ENABLED, CLERK_PUBLISHABLE_KEY } from './lib/auth.jsx'

const PROXY_URL = import.meta.env.VITE_CLERK_PROXY_URL || (import.meta.env.PROD ? '/__clerk' : undefined)

const app = (
  <BrowserRouter>
    <AppContextProvider>
      <App />
    </AppContextProvider>
  </BrowserRouter>
)

createRoot(document.getElementById('root')).render(
  CLERK_ENABLED ? (
    <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY} proxyUrl={PROXY_URL}>
      {app}
    </ClerkProvider>
  ) : app,
)
