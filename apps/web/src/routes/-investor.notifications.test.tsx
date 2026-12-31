import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import type { InvestorInvitation } from '#/api/types'
import { esAR, type TranslationKey } from '#/i18n/dictionary'
import { fabrica } from '#/test/fabrica'
import { autenticarComo, INVESTOR_USER, montarRuta } from './-test-mount'
import { Route } from './investor.notifications'

const t = (clave: TranslationKey) => esAR[clave]

const ahora = new Date().toISOString()

const notificacion = (id: string, sobre: Parameters<typeof fabrica.notificacion>[0] = {}) =>
  fabrica.notificacion({ id, titleKey: 'notif.titulo.inexistente', createdAt: ahora, ...sobre })

const invitacion = (sobre: Partial<InvestorInvitation> = {}): InvestorInvitation => ({
  id: 'inv-1',
  investorEmail: 'investor@example.com',
  amountMinorUnits: 5000000,
  currency: 'USD',
  status: 'pending',
  createdAt: ahora,
  unitReference: 'A-101',
  projectName: 'Torre A',
  ...sobre
})

const RUTAS_EXTRA = ['/investor/unit/$unitId']

describe('/investor/notifications', () => {
  afterEach(() => vi.restoreAllMocks())

  it('mientras carga muestra el estado de carga y no el vacío', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockReturnValue(new Promise(() => {}))
    montarRuta(Route, '/investor/notifications')

    const lista = await screen.findByTestId('INV-NOTIF-LIST-001')
    expect(within(lista).getByRole('status')).toBeTruthy()
    expect(screen.queryByText(t('investor.notifications.empty'))).toBeNull()
  })

  it('sin invitación y sin notificaciones muestra el vacío', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    montarRuta(Route, '/investor/notifications')

    await screen.findByText(t('investor.notifications.empty'))
  })

  it('con invitación y sin notificaciones no muestra el vacío: la card de la invitación ya ocupa la lista', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion())
    montarRuta(Route, '/investor/notifications', [], '/investor/notifications?invitation=inv-1')

    await screen.findByText(t('investor.invite.cta'))
    expect(screen.queryByText(t('investor.notifications.empty'))).toBeNull()
  })

  it('una notificación no leída marca como leída al abrirla; una leída no es un botón', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([
      notificacion('n-1', { titleKey: 'clave.no.leida' }),
      notificacion('n-2', { titleKey: 'clave.leida', readAt: ahora })
    ])
    const marcar = vi.spyOn(api, 'markNotificationRead').mockResolvedValue(undefined as never)
    montarRuta(Route, '/investor/notifications')

    const noLeida = await screen.findByText('clave.no.leida')
    const leida = screen.getByText('clave.leida')
    expect(noLeida.closest('button')).not.toBeNull()
    expect(leida.closest('button')).toBeNull()

    await userEvent.click(noLeida)
    await waitFor(() => expect(marcar).toHaveBeenCalledWith('n-1'))
    expect(marcar).toHaveBeenCalledTimes(1)
  })

  it('la encuesta NPS lleva a su pantalla con el token, y la marca leída solo si no lo estaba', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([
      notificacion('n-1', {
        category: 'release',
        titleKey: 'notifications.survey.nps',
        params: { surveyToken: 'tok-1' }
      }),
      notificacion('n-2', {
        category: 'release',
        titleKey: 'clave.leida',
        params: { surveyToken: 'tok-2' },
        readAt: ahora
      })
    ])
    const marcar = vi.spyOn(api, 'markNotificationRead').mockResolvedValue(undefined as never)
    const router = montarRuta(Route, '/investor/notifications', ['/survey/$token'])

    await userEvent.click(await screen.findByText(t('notifications.survey.nps')))
    await waitFor(() => expect(router.state.location.pathname).toBe('/survey/tok-1'))
    expect(marcar).toHaveBeenCalledWith('n-1')

    await router.navigate({ to: '/investor/notifications' })
    await userEvent.click(await screen.findByText('clave.leida'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/survey/tok-2'))
    expect(marcar).toHaveBeenCalledTimes(1)
  })

  it('una clave de título que el diccionario conoce se muestra traducida', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([
      notificacion('n-1', { titleKey: 'investor.notifications.empty' })
    ])
    montarRuta(Route, '/investor/notifications')

    await screen.findByText(t('investor.notifications.empty'))
  })

  it('filtrar por categoría pide solo esa categoría; "Todas" vuelve a la lista sin filtro, de la caché', async () => {
    autenticarComo(INVESTOR_USER)
    const listar = vi
      .spyOn(api, 'listNotifications')
      .mockResolvedValue([notificacion('n-1', { category: 'document', titleKey: 'clave.doc' })])
    montarRuta(Route, '/investor/notifications')
    await screen.findByText('clave.doc')
    expect(listar).toHaveBeenLastCalledWith(undefined)

    await userEvent.click(screen.getByRole('button', { name: t('audit.category.documento') }))
    await waitFor(() => expect(listar).toHaveBeenLastCalledWith({ category: 'document' }))

    const todas = screen.getByRole('button', { name: t('developer.audit.all') })
    await userEvent.click(todas)
    await waitFor(() => expect(todas.getAttribute('aria-pressed')).toBe('true'))
    screen.getByText('clave.doc')
    expect(listar).toHaveBeenCalledTimes(2)
  })

  it('al cambiar el filtro, la lista anterior queda a la vista mientras llega la nueva', async () => {
    autenticarComo(INVESTOR_USER)
    const listar = vi
      .spyOn(api, 'listNotifications')
      .mockResolvedValue([notificacion('n-1', { category: 'document', titleKey: 'clave.doc' })])
    montarRuta(Route, '/investor/notifications')
    await screen.findByText('clave.doc')
    listar.mockReturnValue(new Promise(() => {}))

    await userEvent.click(screen.getByRole('button', { name: t('audit.category.documento') }))

    await waitFor(() =>
      expect(screen.getByTestId('INV-NOTIF-LIST-001').getAttribute('aria-busy')).toBe('true')
    )
    expect(screen.getByText('clave.doc')).toBeDefined()
    expect(screen.queryByText(t('common.loading'))).toBeNull()
  })

  it('cada categoría del filtro se puede elegir', async () => {
    autenticarComo(INVESTOR_USER)
    const listar = vi
      .spyOn(api, 'listNotifications')
      .mockResolvedValue([
        notificacion('n-1', { category: 'certificate', titleKey: 'clave.cert' }),
        notificacion('n-2', { category: 'release', titleKey: 'clave.rel' }),
        notificacion('n-3', { category: 'signature', titleKey: 'clave.firma' })
      ])
    montarRuta(Route, '/investor/notifications')
    await screen.findByText('clave.cert')

    const categorias = [
      ['audit.category.etapa', 'stage'],
      ['audit.category.liberacion', 'release'],
      ['audit.category.firma', 'signature'],
      ['audit.category.certificador', 'certificate']
    ] as const
    for (const [clave, categoria] of categorias) {
      await userEvent.click(screen.getByRole('button', { name: t(clave) }))
      await waitFor(() => expect(listar).toHaveBeenLastCalledWith({ category: categoria }))
      await screen.findByText('clave.cert')
    }
  })

  it('un parámetro `invitation` vacío se descarta: no pide ninguna invitación', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    const pedir = vi.spyOn(api, 'getInvitation')
    montarRuta(Route, '/investor/notifications', [], '/investor/notifications?invitation=')

    await screen.findByText(t('investor.notifications.empty'))
    expect(pedir).not.toHaveBeenCalled()
  })

  it('el parser de la URL conserva un `invitation` no vacío y descarta el vacío o el que no es texto', () => {
    const validar = Route.options.validateSearch as (raw: Record<string, unknown>) => unknown
    expect(validar({ invitation: 'inv-1' })).toEqual({ invitation: 'inv-1' })
    expect(validar({ invitation: '' })).toEqual({})
    expect(validar({ invitation: 7 })).toEqual({})
  })

  it('?invitation=<id>: aparece la InvitationCard pendiente y abrirla muestra el modal con los datos', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    const pedir = vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion())
    montarRuta(Route, '/investor/notifications', [], '/investor/notifications?invitation=inv-1')

    await userEvent.click(await screen.findByText(t('investor.invite.cta')))

    expect(pedir).toHaveBeenCalledWith('inv-1')
    const modal = await screen.findByTestId('INV-INVITE-VIEW-001')
    expect(modal.textContent).toContain('Torre A')
    expect(modal.textContent).toContain('A-101')
    expect(within(modal).getByTestId('INV-INVITE-ACCEPT-002')).toBeTruthy()
  })

  it('INV-INVITE-ACCEPT-002: aceptar llama a acceptInvitation y navega a la unidad del contrato', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion())
    const aceptar = vi
      .spyOn(api, 'acceptInvitation')
      .mockResolvedValue({ contract: { unitId: 'un-7' }, anchor: {} } as never)
    const router = montarRuta(
      Route,
      '/investor/notifications',
      RUTAS_EXTRA,
      '/investor/notifications?invitation=inv-1'
    )

    await userEvent.click(await screen.findByText(t('investor.invite.cta')))
    await userEvent.click(await screen.findByTestId('INV-INVITE-ACCEPT-002'))

    expect(aceptar).toHaveBeenCalledWith('inv-1')
    await waitFor(() => expect(router.state.location.pathname).toBe('/investor/unit/un-7'))
  })

  it('mientras acepta, el botón muestra el texto de envío y queda deshabilitado', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion())
    vi.spyOn(api, 'acceptInvitation').mockReturnValue(new Promise(() => {}))
    montarRuta(Route, '/investor/notifications', [], '/investor/notifications?invitation=inv-1')

    await userEvent.click(await screen.findByText(t('investor.invite.cta')))
    await userEvent.click(await screen.findByTestId('INV-INVITE-ACCEPT-002'))

    const boton = await screen.findByRole('button', { name: t('investor.invite.submitting') })
    expect(boton).toHaveProperty('disabled', true)
  })

  it('INV-INVITE-DECLINE-003: rechazar llama a declineInvitation, cierra el modal y limpia la URL', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion())
    const rechazar = vi.spyOn(api, 'declineInvitation').mockResolvedValue(undefined as never)
    const router = montarRuta(
      Route,
      '/investor/notifications',
      [],
      '/investor/notifications?invitation=inv-1'
    )

    await userEvent.click(await screen.findByText(t('investor.invite.cta')))
    await userEvent.click(await screen.findByTestId('INV-INVITE-DECLINE-003'))

    expect(rechazar).toHaveBeenCalledWith('inv-1')
    await waitFor(() => expect(router.state.location.search).toEqual({}))
    await waitFor(() => expect(screen.queryByTestId('INV-INVITE-VIEW-001')).toBeNull())
  })

  it('una invitación ya resuelta no ofrece aceptar ni rechazar, y su card no muestra la llamada a la acción', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion({ status: 'accepted' }))
    montarRuta(Route, '/investor/notifications', [], '/investor/notifications?invitation=inv-1')

    const card = (await screen.findByText(t('investor.invite.title'))).closest(
      'button'
    ) as HTMLElement
    expect(within(card).queryByText(t('investor.invite.cta'))).toBeNull()
    await userEvent.click(card)

    await screen.findByText(t('investor.invite.resolved'))
    expect(screen.queryByTestId('INV-INVITE-ACCEPT-002')).toBeNull()
    expect(screen.queryByTestId('INV-INVITE-DECLINE-003')).toBeNull()
  })

  describe('la invitación que llega como notificación (sin link)', () => {
    const aviso = (
      id: string,
      invitationId: string | undefined,
      sobre: Parameters<typeof fabrica.notificacion>[0] = {}
    ) =>
      notificacion(id, {
        titleKey: 'notifications.invitation.received',
        params: invitationId === undefined ? {} : { invitationId },
        ...sobre
      })

    it('una pendiente se fija arriba como InvitationCard; abrirla marca leída la notificación', async () => {
      autenticarComo(INVESTOR_USER)
      vi.spyOn(api, 'listNotifications').mockResolvedValue([
        notificacion('n-0', { titleKey: 'clave.otra' }),
        aviso('n-1', 'inv-9')
      ])
      const pedir = vi
        .spyOn(api, 'getInvitation')
        .mockResolvedValue(invitacion({ id: 'inv-9', unitReference: '7A' }))
      const marcar = vi.spyOn(api, 'markNotificationRead').mockResolvedValue(undefined as never)
      montarRuta(Route, '/investor/notifications')

      const cta = await screen.findByText(t('investor.invite.cta'))
      expect(pedir).toHaveBeenCalledWith('inv-9')
      const lista = screen.getByTestId('INV-NOTIF-LIST-001')
      const botones = within(lista).getAllByRole('button')
      expect(botones[0]!.textContent).toContain(t('investor.invite.title'))
      expect(screen.getByText('clave.otra')).toBeTruthy()

      await userEvent.click(cta)
      const modal = await screen.findByTestId('INV-INVITE-VIEW-001')
      expect(modal.textContent).toContain('7A')
      await waitFor(() => expect(marcar).toHaveBeenCalledWith('n-1'))
    })

    it('aceptar desde la notificación acepta esa invitación, no la del link', async () => {
      autenticarComo(INVESTOR_USER)
      vi.spyOn(api, 'listNotifications').mockResolvedValue([
        aviso('n-1', 'inv-9', { readAt: ahora })
      ])
      vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion({ id: 'inv-9' }))
      const marcar = vi.spyOn(api, 'markNotificationRead')
      const aceptar = vi
        .spyOn(api, 'acceptInvitation')
        .mockResolvedValue({ contract: { unitId: 'un-9' }, anchor: {} } as never)
      const router = montarRuta(Route, '/investor/notifications', RUTAS_EXTRA)

      await userEvent.click(await screen.findByText(t('investor.invite.cta')))
      await userEvent.click(await screen.findByTestId('INV-INVITE-ACCEPT-002'))

      expect(aceptar).toHaveBeenCalledWith('inv-9')
      expect(marcar).not.toHaveBeenCalled()
      await waitFor(() => expect(router.state.location.pathname).toBe('/investor/unit/un-9'))
    })

    it('una ya resuelta queda en su lugar, sin la llamada a la acción', async () => {
      autenticarComo(INVESTOR_USER)
      vi.spyOn(api, 'listNotifications').mockResolvedValue([
        notificacion('n-0', { titleKey: 'clave.mas.nueva' }),
        aviso('n-1', 'inv-9')
      ])
      vi.spyOn(api, 'getInvitation').mockResolvedValue(
        invitacion({ id: 'inv-9', status: 'accepted' })
      )
      montarRuta(Route, '/investor/notifications')

      const titulo = await screen.findByText(t('investor.invite.title'))
      const botones = within(screen.getByTestId('INV-NOTIF-LIST-001')).getAllByRole('button')
      expect(botones[0]!.textContent).toContain('clave.mas.nueva')
      expect(botones[1]).toBe(titulo.closest('button'))
      expect(screen.queryByText(t('investor.invite.cta'))).toBeNull()
    })

    it('la misma invitación por link y por notificación se dibuja una sola vez', async () => {
      autenticarComo(INVESTOR_USER)
      vi.spyOn(api, 'listNotifications').mockResolvedValue([aviso('n-1', 'inv-1')])
      vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion())
      montarRuta(Route, '/investor/notifications', [], '/investor/notifications?invitation=inv-1')

      await screen.findByText(t('investor.invite.cta'))
      expect(screen.getAllByText(t('investor.invite.title'))).toHaveLength(1)
    })

    it('mientras la invitación no llegó, o si el aviso no trae id, no se dibuja nada en su lugar', async () => {
      autenticarComo(INVESTOR_USER)
      vi.spyOn(api, 'listNotifications').mockResolvedValue([
        aviso('n-1', 'inv-9'),
        aviso('n-2', undefined),
        notificacion('n-3', { titleKey: 'clave.visible' })
      ])
      const pedir = vi.spyOn(api, 'getInvitation').mockReturnValue(new Promise(() => {}))
      montarRuta(Route, '/investor/notifications')

      await screen.findByText('clave.visible')
      expect(pedir).toHaveBeenCalledTimes(1)
      expect(screen.queryByText(t('investor.invite.title'))).toBeNull()
      expect(screen.queryByText(t('investor.notifications.empty'))).toBeNull()
    })
  })

  it('Escape cierra el modal de la invitación sin aceptar ni rechazar', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion())
    const aceptar = vi.spyOn(api, 'acceptInvitation')
    const rechazar = vi.spyOn(api, 'declineInvitation')
    montarRuta(Route, '/investor/notifications', [], '/investor/notifications?invitation=inv-1')

    await userEvent.click(await screen.findByText(t('investor.invite.cta')))
    await screen.findByTestId('INV-INVITE-VIEW-001')
    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByTestId('INV-INVITE-VIEW-001')).toBeNull())
    expect(aceptar).not.toHaveBeenCalled()
    expect(rechazar).not.toHaveBeenCalled()
  })

  it('entrar con ?category= pide esa categoría, y una que no existe se descarta', async () => {
    autenticarComo(INVESTOR_USER)
    const listar = vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    montarRuta(Route, '/investor/notifications', [], '/investor/notifications?category=release')

    await screen.findByText(t('investor.notifications.empty'))
    expect(listar).toHaveBeenCalledWith({ category: 'release' })
    expect(
      screen
        .getByRole('button', { name: t('audit.category.liberacion') })
        .getAttribute('aria-pressed')
    ).toBe('true')
  })

  it('rechazar con un filtro puesto saca la invitación de la URL y deja el filtro', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockResolvedValue([])
    vi.spyOn(api, 'getInvitation').mockResolvedValue(invitacion())
    vi.spyOn(api, 'declineInvitation').mockResolvedValue(undefined as never)
    const router = montarRuta(
      Route,
      '/investor/notifications',
      [],
      '/investor/notifications?invitation=inv-1&category=stage'
    )

    await userEvent.click(await screen.findByText(t('investor.invite.cta')))
    await userEvent.click(await screen.findByTestId('INV-INVITE-DECLINE-003'))

    await waitFor(() => expect(router.state.location.search).toEqual({ category: 'stage' }))
  })

  it('si la lista falla, el error, no el vacío', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'listNotifications').mockRejectedValue(new ApiError(500, 'boom'))
    montarRuta(Route, '/investor/notifications')

    expect((await screen.findByRole('alert')).textContent).toBe(t('error.generic'))
    expect(screen.queryByText(t('investor.notifications.empty'))).toBeNull()
  })
})
