import type { NotificationCategory } from '@plataforma/shared'
import { queryOptions } from '@tanstack/react-query'
import { api } from '../port'
import { SIN_ANCLAJE } from './frescura'

export const notificacionQueries = {
  lista: (categoria: NotificationCategory | null) =>
    queryOptions({
      queryKey: ['notificacion', 'lista', categoria],
      queryFn: () => api.listNotifications(categoria ? { category: categoria } : undefined),
      ...SIN_ANCLAJE
    }),
  deUnidad: (unitId: string, categoria: NotificationCategory | null) =>
    queryOptions({
      queryKey: ['notificacion', 'unidad', unitId, categoria],
      queryFn: () =>
        api.listNotifications({ unitId, ...(categoria ? { category: categoria } : {}) }),
      ...SIN_ANCLAJE
    }),
  noLeidas: () =>
    queryOptions({
      queryKey: ['notificacion', 'no-leidas'],
      queryFn: () => api.getUnreadCount(),
      ...SIN_ANCLAJE
    })
}
