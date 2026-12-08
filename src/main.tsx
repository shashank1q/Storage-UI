import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'

// Restore path after GitHub Pages 404.html redirect
const redirect = sessionStorage.getItem('fileshare-redirect')
if (redirect) {
  sessionStorage.removeItem('fileshare-redirect')
  const base = '/fileshare-ui'
  if (redirect.startsWith(base)) {
    history.replaceState(null, '', redirect)
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/fileshare-ui">
      <App />
    </BrowserRouter>
  </StrictMode>,
)
