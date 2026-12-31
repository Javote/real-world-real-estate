import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '#/api/port'
import { esAR } from '#/i18n/dictionary'
import { autenticarComo, INVESTOR_USER, montarRuta } from './-test-mount'
import { Route } from './investor.profile'

describe('/investor/profile', () => {
  afterEach(() => vi.restoreAllMocks())

  it('INV-PROFILE-VIEW-001: renderiza ProfileScreen con el rol y el testId del investor', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'getProfile').mockResolvedValue({
      id: INVESTOR_USER.id,
      email: INVESTOR_USER.email,
      role: 'buyer',
      fullName: INVESTOR_USER.fullName,
      isActive: true,
      notificationPrefsJson: null,
      createdAt: new Date(),
      updatedAt: new Date()
    } as never)

    const router = montarRuta(Route, '/investor/profile', ['/investor/audit-log'])

    await screen.findByText(INVESTOR_USER.email)
    expect(screen.getByTestId('INV-PROFILE-VIEW-001').textContent).toContain(INVESTOR_USER.fullName)

    await userEvent.click(
      screen.getByRole('button', { name: new RegExp(esAR['investor.audit.title']) })
    )
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/investor/audit-log'))
  })
})
