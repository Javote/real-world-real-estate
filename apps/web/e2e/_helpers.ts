import { expect, type Page } from '@playwright/test'

import { passwordDe, ROL_DE_SOLAPA, SOLAPA_ES } from './_credenciales.ts'

export async function waitForHydration(page: Page) {
  const username = page.getByLabel('Usuario')
  await expect(username).toBeVisible()
  await expect(async () => {
    await page.getByRole('tab', { name: 'Inversor' }).click()
    await expect(username).toHaveValue('buyer@example.com')
  }).toPass({ timeout: 20_000, intervals: [250, 500, 1000] })
}

export async function loginConSolapa(page: Page, rol: string) {
  await page.goto('/login')
  await waitForHydration(page)

  await page.getByRole('tab', { name: SOLAPA_ES[rol] ?? rol }).click()
  await expect(page.getByLabel('Usuario')).not.toHaveValue('')
  const rolSembrado = ROL_DE_SOLAPA[rol]
  if (!rolSembrado) throw new Error(`Solapa sin rol del seed: ${rol}`)
  await page.getByLabel('Contraseña').fill(passwordDe(rolSembrado))

  await page.getByRole('button', { name: /ingresar|sign in/i }).click()

  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('proptrust.session') !== null), {
      timeout: 15_000
    })
    .toBe(true)
}

/**
 * Un autenticador de plataforma virtual (CDP), con la persona ya verificada: es lo que en un teléfono
 * son la huella o la cara. Se agrega antes de entrar, y vive lo que vive la página (D-112).
 */
export async function conAutenticadorVirtual(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  })
}

/**
 * Ancla el lote firmándolo. Si el developer del seed ya tiene passkeys de otro test, este dispositivo
 * no las tiene: la pantalla lo dice y ofrece registrar una acá, que es el camino de una persona que
 * cambió de teléfono. Lo recorre y vuelve a anclar.
 */
export async function anclarFirmando(page: Page) {
  const subida = () =>
    page.waitForResponse(
      (r) => r.request().method() === 'POST' && /\/stages\/[^/]+\/evidence$/.test(r.url())
    )
  const anclar = page.getByRole('button', { name: /anclar evidencia|anchor evidence/i })
  const registrar = page.getByTestId('DEV-PASSKEY-REGISTER-001')

  const primera = subida()
  await anclar.click()
  const quePaso = await Promise.race([
    primera.then(() => 'subio' as const),
    registrar.waitFor().then(() => 'falta' as const)
  ])
  if (quePaso === 'subio') return
  primera.catch(() => {})

  await registrar.click()
  await expect(page.getByTestId('DEV-EVIDENCE-SIGNATURE-001')).toBeHidden()
  const segunda = subida()
  await anclar.click()
  await segunda
}
