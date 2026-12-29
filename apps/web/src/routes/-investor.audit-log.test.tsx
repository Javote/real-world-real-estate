import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import type { AuditEvent } from '#/api/types'
import { truncateHash } from '#/components/domain/HashChip'
import { esAR } from '#/i18n/dictionary'
import { autenticarComo, INVESTOR_USER, montarRuta } from './-test-mount'
import { Route } from './investor.audit-log'

const TXID = 'a'.repeat(64)

const evento = (sobre: Partial<AuditEvent>): AuditEvent => ({
  id: 'e-1',
  action: 'LOGIN',
  entityType: 'User',
  entityId: 'u-1',
  metadataJson: null,
  createdAt: '2026-06-01T12:00:00.000Z',
  actorName: INVESTOR_USER.fullName,
  actorRole: 'buyer',
  ...sobre
})

const montar = () => {
  autenticarComo(INVESTOR_USER)
  return montarRuta(Route, '/investor/audit-log', ['/investor/profile'])
}

describe('/investor/audit-log', () => {
  afterEach(() => vi.restoreAllMocks())

  it('INV-AUDIT-LIST-001: muestra lo que hizo, sin llamarlo "etapa", y su comprobante', async () => {
    vi.spyOn(api, 'listOwnAuditLog').mockResolvedValue({
      items: [
        evento({}),
        evento({
          id: 'e-2',
          action: 'ACCEPT_INVITATION',
          metadataJson: JSON.stringify({ txid: TXID })
        })
      ],
      nextCursor: null
    })
    montar()

    const lista = await screen.findByTestId('INV-AUDIT-LIST-001')
    await within(lista).findByText(esAR['audit.action.LOGIN'])
    expect(within(lista).getByText(esAR['audit.action.ACCEPT_INVITATION'])).toBeTruthy()
    expect(within(lista).getAllByText(esAR['role.buyer'])).toHaveLength(2)
    expect(within(lista).queryByText(esAR['audit.category.etapa'])).toBeNull()

    await userEvent.click(within(lista).getByRole('button', { name: truncateHash(TXID) }))
    expect(await screen.findByTestId('INV-AUDIT-VERIFY-002')).toBeTruthy()
  })

  it('si no llega dice el error, no que no hay eventos', async () => {
    vi.spyOn(api, 'listOwnAuditLog').mockRejectedValue(new ApiError(500, 'no'))
    montar()

    expect((await screen.findByRole('alert')).textContent).toBe(esAR['error.generic'])
    expect(screen.queryByText(esAR['developer.audit.empty'])).toBeNull()
  })

  it('la flecha de volver lleva al perfil', async () => {
    vi.spyOn(api, 'listOwnAuditLog').mockResolvedValue({ items: [], nextCursor: null })
    const router = montar()

    await userEvent.click(await screen.findByRole('button', { name: esAR['nav.back'] }))
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/investor/profile'))
  })
})
