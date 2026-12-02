// Imported first and on its own, before React does anything: it attaches
// the `beforeinstallprompt` listener at the very moment this script runs,
// so we can never miss the event just because a component's useEffect
// attached its own listener too late. See the file itself for why.
import '@/lib/pwaInstallBus.js'
// v4.035 — demo mode: swaps localStorage for an in-memory copy before anything reads it
import '@/lib/demo/demoBoot.js'
import { isDemoMode } from '@/lib/demo/demoMode'

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { installPhotoRetry } from '@/lib/photoRetry.js'

// v4.024 — pictures of catches are asked for again when a request fails
installPhotoRetry()

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)

// Registers the PWA shell cache (public/sw.js) so the app can be installed
// from the browser on Android/desktop and still opens when offline. Only in
// production — a service worker caching the dev server just causes stale
// reloads while iterating locally.
if ('serviceWorker' in navigator && import.meta.env.PROD && !isDemoMode()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
}
