import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import './lib/install.ts' // listens for the browser's install prompt, which fires early
import { startSession } from './lib/session.ts'
import { syncOnlineState } from './lib/useOnline.ts'

startSession()
syncOnlineState()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
