import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, vi } from 'vitest'

configure({ asyncUtilTimeout: 5000 })

// Esto corre antes de cada archivo, y varios comparten el proceso: cada uno arranca en `/`, con el DOM
// vacío y sin nada guardado.
localStorage.clear()
sessionStorage.clear()
// Una descarga deja la ventana en su `blob:`, y de ahí `history` no puede volver. jsdom no navega.
;(window as { happyDOM?: { setURL(url: string): void } }).happyDOM?.setURL('http://localhost:3000/')
document.body.replaceChildren()

window.scrollTo = () => {}

HTMLCanvasElement.prototype.getContext = () => null

// Testing Library limpia sola únicamente en el primer archivo del proceso, que es el que la importa.
afterEach(cleanup)

// Al terminar y no al empezar el siguiente: para entonces la ventana es otra, y devolverle el
// `location` de la anterior la rompe.
afterAll(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
