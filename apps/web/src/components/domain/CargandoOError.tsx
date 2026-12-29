import { claveDeError } from '#/api/claveDeError'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { Loading } from './Loading'

/** Lo que va en el lugar de los datos mientras no están: el error si la consulta falló, si no la carga. */
export function CargandoOError({ error }: { error: Error | null }) {
  const { t } = useTranslation()

  return error ? (
    <p role="alert" className={CARD_SHELL_EMPTY}>
      {t(claveDeError(error))}
    </p>
  ) : (
    <Loading />
  )
}
