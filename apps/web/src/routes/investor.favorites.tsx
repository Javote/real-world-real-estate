import { createFileRoute } from '@tanstack/react-router'
import { favoritoQueries } from '#/api/queries'
import { Loading } from '#/components/domain/Loading'
import { PanelLayout } from '#/components/PanelLayout'
import { TarjetaDeProyecto } from '#/components/TarjetaDeProyecto'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { useFavoritos } from '#/lib/favoritos'

export const Route = createFileRoute('/investor/favorites')({
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(favoritoQueries.lista())
  },
  component: InvestorFavorites
})

function InvestorFavorites() {
  const { t } = useTranslation()
  const { favoritos, isPending, alternar } = useFavoritos()

  const lista = favoritos ?? []

  return (
    <PanelLayout
      title={t('investor.favorites.title')}
      context={t('investor.favorites.context', { count: String(lista.length) })}
    >
      <section className="flex flex-col gap-s4" data-testid="INV-FAV-LIST-001">
        {isPending ? (
          <Loading />
        ) : lista.length ? (
          lista.map((proyecto, i) => (
            <TarjetaDeProyecto
              key={proyecto.id}
              proyecto={proyecto}
              favorito
              onAlternar={alternar}
              {...(i === 0 ? { favoriteTestId: 'INV-FAV-TOGGLE-002' } : {})}
            />
          ))
        ) : (
          <p className={CARD_SHELL_EMPTY}>{t('investor.favorites.empty')}</p>
        )}
      </section>
    </PanelLayout>
  )
}
