import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import Crash from './components/Crash'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './styles.css'

// Width of the window buttons drawn over the top bar, as --wco, so the header leaves room for them.
type Overlay = EventTarget & { visible: boolean; getTitlebarAreaRect(): DOMRect }
const overlay = (navigator as Navigator & { windowControlsOverlay?: Overlay }).windowControlsOverlay
function measureControls(): void {
  if (!overlay?.visible) return
  const r = overlay.getTitlebarAreaRect()
  const w = Math.max(0, Math.round(window.innerWidth - (r.x + r.width)))
  document.documentElement.style.setProperty('--wco', `${w > 0 && w < 240 ? w : 138}px`) // the buttons are ~138px; anything wider is a bad reading
}
if (overlay) {
  measureControls()
  overlay.addEventListener('geometrychange', measureControls)
  window.addEventListener('resize', measureControls)
} else if (/Windows/.test(navigator.userAgent)) {
  document.documentElement.style.setProperty('--wco', '138px')
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Crash>
      <App />
    </Crash>
  </React.StrictMode>
)
