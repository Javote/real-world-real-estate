// Sin componentes: `validateSearch` corre en el JS inicial y arrastraría el filtro entero.
export const CATEGORIAS = ['stage', 'document', 'release', 'signature', 'certificate'] as const
export type NotifCategory = (typeof CATEGORIAS)[number]

/** La categoría de la URL; una que no existe no filtra. */
export function categoriaDeLaUrl(raw: Record<string, unknown>): { category?: NotifCategory } {
  const categoria = CATEGORIAS.find((c) => c === raw.category)
  return categoria ? { category: categoria } : {}
}
