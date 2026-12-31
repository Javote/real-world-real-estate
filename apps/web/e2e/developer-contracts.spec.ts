import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { loginConSolapa } from './_helpers'

const token = (page: import('@playwright/test').Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('proptrust.session') ?? '{}')?.token ?? null)

async function cambiarDeRol(page: import('@playwright/test').Page, rol: string) {
  await page.goto('/login')
  await page.evaluate(() => localStorage.clear())
  await loginConSolapa(page, rol)
}

test.describe('Filas 40-41 — los contratos como registro', () => {
  test('DEV ve el acuerdo con su anclaje, y sin etapa certificada no puede liberar', async ({
    page
  }) => {
    await loginConSolapa(page, 'Developer')

    const tokenDev = await token(page)
    const referencia = `CON-${Date.now().toString().slice(-6)}`

    const { projectId, unitId, invitationId } = await page.evaluate(
      async ([t, ref]) => {
        const headers = { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }

        const proyectos = await (await fetch('/api/v1/developer/projects', { headers })).json()
        const proyecto = proyectos.find((p: { name: string }) => p.name === 'Torre A')

        const unidad = await (
          await fetch(`/api/v1/developer/projects/${proyecto.id}/units`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ unitReference: ref, floor: 2, sizeM2: 60 })
          })
        ).json()

        const invitacion = await (
          await fetch(`/api/v1/developer/projects/${proyecto.id}/invitations`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              unitId: unidad.id,
              investorEmail: 'buyer@example.com',
              amountMinorUnits: 12_000_000,
              currency: 'USD'
            })
          })
        ).json()

        return {
          projectId: proyecto.id as string,
          unitId: unidad.id as string,
          invitationId: invitacion.id as string
        }
      },
      [tokenDev, referencia] as const
    )

    await cambiarDeRol(page, 'Investor')
    const tokenInv = await token(page)
    const aceptado = await page.evaluate(
      async ([t, id]) => {
        const res = await fetch(`/api/v1/investor/invitations/${id}/accept`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
          body: '{}'
        })
        return res.status
      },
      [tokenInv, invitationId] as const
    )
    expect(aceptado).toBe(201)

    await cambiarDeRol(page, 'Developer')
    await page.goto(`/developer/project/${projectId}`)
    await expect(page.getByTestId('DEV-PROJECT-DETAIL-001')).toBeVisible()

    await page.getByRole('button', { name: /contratos|contracts/i }).click()
    await expect(page.getByTestId('DEV-CONTRACTS-LIST-001')).toBeVisible()

    const tarjeta = page.locator('article').filter({ hasText: referencia })
    await expect(tarjeta).toBeVisible()
    await expect(tarjeta).toContainText(/vendida|sold/i)
    await expect(tarjeta.getByText(/registrado en cadena|recorded on chain/i)).toBeVisible()

    const cronograma = tarjeta.getByTestId('CONTRACT-SCHEDULE')
    await expect(cronograma).toContainText(/0 (de|of) \d+ (etapas liberadas|stages released)/)
    await expect(cronograma.getByRole('listitem').first()).toContainText(
      /sin liberar|not released/i
    )

    await expect(page.getByTestId('DEV-RELEASE-EXECUTE-002')).toHaveCount(0)

    const documento = tarjeta.getByTestId('DEV-CONTRACT-DOCUMENT-001')
    const pdf = Buffer.from(`%PDF-1.4\n${referencia}\n%%EOF\n`)
    const hash = createHash('sha256').update(pdf).digest('hex')
    await documento.getByRole('button', { name: /subir contrato|upload signed/i }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo
      .locator('input[type="file"]')
      .setInputFiles({ name: 'contrato.pdf', mimeType: 'application/pdf', buffer: pdf })
    await dialogo.getByRole('button', { name: /subir contrato|upload signed/i }).click()

    await expect(dialogo).toHaveCount(0)
    await expect(documento).toContainText(`${hash.slice(0, 6)}...${hash.slice(-4)}`)
    await expect(documento.getByText(/^(pendiente|pending)$/i)).toBeVisible()

    const descarga = page.waitForEvent('download')
    await documento.getByRole('button', { name: /descargar|download/i }).click()
    expect(readFileSync(await (await descarga).path())).toEqual(pdf)

    await cambiarDeRol(page, 'Investor')
    await page.goto(`/investor/unit/${unitId}/contract`)
    const suyo = page.getByTestId('INV-CONTRACT-CONFIRM-003')
    const confirmar = suyo.getByRole('button', { name: /confirmar que|confirm this/i })
    await expect(suyo).toContainText(`${hash.slice(0, 6)}...${hash.slice(-4)}`)
    await expect(confirmar).toBeDisabled()

    const suDescarga = page.waitForEvent('download')
    await suyo.getByRole('button', { name: /descargar|download/i }).click()
    expect(readFileSync(await (await suDescarga).path())).toEqual(pdf)
    await confirmar.click()
    await page.getByRole('button', { name: /sí, es mi contrato|yes, it is my contract/i }).click()
    await expect(suyo.getByText(/lo confirmaste el|you confirmed it on/i)).toBeVisible()
    await expect(confirmar).toHaveCount(0)
    await expect(suyo.getByText(/registrado en cadena|recorded on chain/i)).toBeVisible()
    await expect(suyo).toContainText(/txid/i)
  })
})
