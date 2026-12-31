import { expect, test } from '@playwright/test'
import { loginConSolapa } from './_helpers'
import { conWallet } from './_wallet'

test('PROFILE-WALLET-001 · vincular la wallet firmando un mensaje, y desvincularla', async ({
  page
}, info) => {
  // Una persona y una wallet por proyecto: los dos corren a la vez contra la misma base.
  const enCelular = info.project.name === 'mobile'
  await conWallet(page, enCelular ? 1 : 2)
  await loginConSolapa(page, enCelular ? 'Certifier' : 'Notary')
  await page.goto(enCelular ? '/certifier/profile' : '/notary/profile')

  const tarjeta = page.getByTestId('PROFILE-WALLET-001')
  await tarjeta.getByRole('button', { name: /vincular mi wallet|link my wallet/i }).click()
  await tarjeta.getByRole('button', { name: /wallet de prueba/i }).click()
  await expect(tarjeta.getByText(/vinculada el|linked on/i)).toBeVisible()
  await expect(tarjeta.getByText(/^addr_t/)).toBeVisible()
  if (process.env.E2E_SALIDA) {
    await tarjeta.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.E2E_SALIDA}/wallet-${info.project.name}.png` })
  }

  await tarjeta.getByRole('button', { name: /desvincular|unlink/i }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /desvincular|unlink/i })
    .click()
  await expect(
    tarjeta.getByRole('button', { name: /vincular mi wallet|link my wallet/i })
  ).toBeVisible()
})
