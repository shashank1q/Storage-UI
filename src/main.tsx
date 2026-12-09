import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'

const basename = import.meta.env.BASE_URL.replace(/\/$/, '')

// Restore path after GitHub Pages 404.html redirect
const redirect = sessionStorage.getItem('fileshare-redirect')
if (redirect) {
  sessionStorage.removeItem('fileshare-redirect')
  if (redirect.startsWith(basename)) {
    history.replaceState(null, '', redirect)
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
