import { queryOptions } from '@tanstack/react-query'
import { api } from '../port'
import { SIN_ANCLAJE } from './frescura'

export const disputaQueries = {
  abiertas: (projectId: string) =>
    queryOptions({
      queryKey: ['disputa', projectId, 'abiertas'],
      queryFn: () => api.listOpenDisputes(projectId),
      ...SIN_ANCLAJE
    })
}
