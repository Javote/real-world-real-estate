import { expect, test } from '@playwright/test'
import { loginConSolapa } from './_helpers'

async function tokenDe(page: import('@playwright/test').Page) {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem('proptrust.session') ?? '{}')?.token ?? null
  )
}

test.describe('Certifier', () => {
  test('CER-PANEL-001 · CER-ASSIGNMENTS-002 · panel con KPIs y cola de asignados', async ({
    page
  }) => {
    await loginConSolapa(page, 'Certifier')
    await expect(page).toHaveURL(/\/certifier/)
    await expect(page.getByTestId('CER-PANEL-001')).toBeVisible()
    await expect(page.getByTestId('CER-ASSIGNMENTS-002')).toBeVisible()
  })

  test('CER-STAGE-VIEW-001 · CER-CERTIFY-001 · CER-OBSERVE-001 · certificar una etapa', async ({
    page
  }) => {
    await loginConSolapa(page, 'Certifier')

    const token = await tokenDe(page)
    const stageId = await page.evaluate(async (t) => {
      const res = await fetch('/api/v1/certifier/assignments', {
        headers: { Authorization: `Bearer ${t}` }
      })
      const asignados = await res.json()
      return asignados[0]?.stageId ?? null
    }, token)
    expect(stageId).not.toBeNull()

    await page.goto(`/certifier/stage/${stageId}`)
    await expect(page.getByTestId('CER-STAGE-VIEW-001')).toBeVisible()

    await expect(page.getByTestId('CER-CERTIFY-001')).toBeVisible()

    await page.getByRole('button', { name: /observar|observe/i }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('button', { name: /^(enviar|send)$/i })).toBeDisabled()
  })

  test('CER-STAGE-VIEW-001 · desde Asignados se llega a una etapa que no está en la cola', async ({
    page
  }) => {
    await loginConSolapa(page, 'Certifier')
    await page.goto('/certifier/assigned')

    await page
      .getByRole('main')
      .getByRole('link', { name: /^(etapa|stage) 10:/i })
      .first()
      .click()

    await expect(page.getByTestId('CER-STAGE-VIEW-001')).toBeVisible()
    await expect(page.getByText(/^(etapa|stage) 10$/i)).toBeVisible()
  })

  test('CER-ISSUED-LIST-001 · historial de certificados emitidos', async ({ page }) => {
    await loginConSolapa(page, 'Certifier')
    await page.goto('/certifier/issued')
    await expect(page.getByTestId('CER-ISSUED-LIST-001')).toBeVisible()
  })

  test('CER-PROFILE-001 · perfil del certifier', async ({ page }) => {
    await loginConSolapa(page, 'Certifier')
    await page.goto('/certifier/profile')
    await expect(page.getByTestId('CER-PROFILE-001')).toBeVisible()
    await expect(page.getByText('verifier@example.com')).toBeVisible()
  })
})

test.describe('Notary', () => {
  test('NOT-PANEL-001 · NOT-PENDING-002 · panel con KPIs y cola de dossiers', async ({ page }) => {
    await loginConSolapa(page, 'Notary')
    await expect(page).toHaveURL(/\/notary/)
    await expect(page.getByTestId('NOT-PANEL-001')).toBeVisible()
    await expect(page.getByTestId('NOT-PENDING-002')).toBeVisible()
  })

  test('NOT-DOSSIER-VIEW-001 · NOT-DOSSIER-SIGN-001 · NOT-DOSSIER-REJECT-001 · revisión', async ({
    page
  }) => {
    await loginConSolapa(page, 'Notary')

    const token = await tokenDe(page)
    const dossierId = await page.evaluate(async (t) => {
      const res = await fetch('/api/v1/notary/dossiers/pending', {
        headers: { Authorization: `Bearer ${t}` }
      })
      const pendientes = await res.json()
      return pendientes[0]?.dossierId ?? null
    }, token)
    expect(dossierId).not.toBeNull()

    await page.goto(`/notary/dossier/${dossierId}`)
    await expect(page.getByTestId('NOT-DOSSIER-VIEW-001')).toBeVisible()
    await expect(page.getByTestId('NOT-DOSSIER-SIGN-001')).toBeVisible()
    await expect(page.getByTestId('NOT-DOSSIER-REJECT-001')).toBeVisible()

    await expect(page.getByText(/no certifica|does not certify/i)).toBeVisible()
  })

  test('NOT-SECTION-IDENTITY-001 · NOT-SECTION-LEGAL-002 · NOT-SECTION-FINANCIAL-003 · deja constancia de una sección', async ({
    page
  }) => {
    await loginConSolapa(page, 'Notary')
    await page.goto('/notary/dossiers')
    const token = await tokenDe(page)
    const dossierId = await page.evaluate(async (t) => {
      const res = await fetch('/api/v1/notary/dossiers/pending', {
        headers: { Authorization: `Bearer ${t}` }
      })
      return (await res.json())[0].dossierId
    }, token)

    await page.goto(`/notary/dossier/${dossierId}`)
    await expect(page.getByTestId('NOT-SECTION-LEGAL-002')).toBeVisible()
    await expect(page.getByTestId('NOT-SECTION-FINANCIAL-003')).toBeVisible()

    // Los dos proyectos comparten la base: el que llega segundo ya la encuentra revisada.
    const identidad = page.getByTestId('NOT-SECTION-IDENTITY-001')
    const constancia = identidad.getByText(/dejó constancia de haberla|recorded reviewing/i)
    const boton = identidad.getByRole('button', { name: /dejar constancia|record that/i })
    await expect(constancia.or(boton)).toBeVisible()
    if (await boton.isVisible()) await boton.click()
    await expect(constancia).toBeVisible()
    await expect(boton).toBeHidden()
  })

  test('NOT-SIGNED-LIST-001 · historial de firmas', async ({ page }) => {
    await loginConSolapa(page, 'Notary')
    await page.goto('/notary/signed')
    await expect(page.getByTestId('NOT-SIGNED-LIST-001')).toBeVisible()
  })

  test('NOT-PROFILE-001 · perfil del notario', async ({ page }) => {
    await loginConSolapa(page, 'Notary')
    await page.goto('/notary/profile')
    await expect(page.getByTestId('NOT-PROFILE-001')).toBeVisible()
    await expect(page.getByText('notary@example.com')).toBeVisible()
  })
})

test.describe('Superficies de inventario y avance', () => {
  test('DEV-UNITS-INVENTORY-001 · inventario de unidades', async ({ page }) => {
    await loginConSolapa(page, 'Developer')
    await page.goto('/developer/units')
    await expect(page.getByTestId('DEV-UNITS-INVENTORY-001')).toBeVisible()
  })

  test('DEV-PROGRESS-001 · avance de obra', async ({ page }) => {
    await loginConSolapa(page, 'Developer')
    await page.goto('/developer/progress')
    await expect(page.getByTestId('DEV-PROGRESS-001')).toBeVisible()
  })

  test('INV-UNITS-LIST-001 · mis unidades', async ({ page }) => {
    await loginConSolapa(page, 'Investor')
    await page.goto('/investor/units')
    await expect(page.getByTestId('INV-UNITS-LIST-001')).toBeVisible()
  })

  test('INV-MENU-001 · menú del investor', async ({ page }) => {
    await loginConSolapa(page, 'Investor')
    await page.goto('/investor/menu')
    await expect(page.getByTestId('INV-MENU-001')).toBeVisible()
  })
})
