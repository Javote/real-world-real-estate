import { expect, test } from '@playwright/test'
import { loginConSolapa } from './_helpers'

// SPEC-222: el service worker existe solo en el build de producción.
test.skip(process.env.E2E_BUILD !== '1', 'necesita el build: E2E_BUILD=1')
test.use({ serviceWorkers: 'allow' })

test('PWA · sin red la app abre igual, avisa, y ninguna respuesta de la API queda guardada', async ({
  page,
  context
}) => {
  const pedidos: string[] = []
  page.on('request', (r) => pedidos.push(new URL(r.url()).pathname))

  await loginConSolapa(page, 'Investor')
  await page.goto('/investor/buy')
  await page.evaluate(() => navigator.serviceWorker.ready)
  // Con el worker a cargo: la primera carga todavía no pasó por él.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  expect(pedidos.some((p) => p.startsWith('/api/'))).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('banner')).toBeVisible()
  // `setOffline` corta la red; el aviso sale del evento del navegador.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    window.dispatchEvent(new Event('offline'))
  })
  await expect(page.getByTestId('PWA-OFFLINE-BANNER-001')).toBeVisible()
  if (process.env.E2E_SALIDA) {
    await page.screenshot({
      path: `${process.env.E2E_SALIDA}/sin-red-${test.info().project.name}.png`
    })
  }

  const guardado = await page.evaluate(async () => {
    const urls: string[] = []
    for (const clave of await caches.keys()) {
      for (const pedido of await (await caches.open(clave)).keys()) urls.push(pedido.url)
    }
    return urls.map((u) => new URL(u).pathname)
  })
  expect(guardado).toContain('/index.html')
  expect(guardado.filter((p) => p !== '/index.html' && !p.startsWith('/assets/'))).toEqual([])

  await context.setOffline(false)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    window.dispatchEvent(new Event('online'))
  })
  await expect(page.getByTestId('PWA-OFFLINE-BANNER-001')).toBeHidden()
})
