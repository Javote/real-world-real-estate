import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { alCambiarEnOtraPestana } from './auth/session'
import { cargarDiccionario } from './i18n/dictionary'
import { getStoredLocale } from './i18n/locale'
import { LocaleProvider } from './i18n/useTranslation'
import { AnnounceProvider } from './lib/announce'
import { erroresDeReact, programarObservabilidad } from './lib/observability'
import { registrarServiceWorker } from './lib/pwa'
import { getRouter } from './router'
import './styles.css'

const router = getRouter()
programarObservabilidad(router)

// `navigator.serviceWorker` es `undefined` fuera de un contexto seguro (http
// que no sea localhost): ahí la app anda igual, sin PWA.
registrarServiceWorker(import.meta.env.PROD, navigator.serviceWorker)

// Recarga entera: los guards deciden de nuevo y no queda en memoria nada de la sesión anterior.
alCambiarEnOtraPestana(() => window.location.reload())

const contenedor = document.getElementById('root')
if (!contenedor) throw new Error('Falta #root en index.html')

function montar(raiz: HTMLElement) {
  createRoot(raiz, erroresDeReact).render(
    <StrictMode>
      <LocaleProvider>
        <AnnounceProvider>
          <RouterProvider router={router} />
        </AnnounceProvider>
      </LocaleProvider>
    </StrictMode>
  )
}

cargarDiccionario(getStoredLocale())
  .catch(() => {})
  .then(() => montar(contenedor))
