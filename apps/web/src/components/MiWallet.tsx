import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Wallet } from 'lucide-react'
import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { invalidaciones, invalidar, usuarioQueries } from '#/api/queries'
import { HashChip } from '#/components/domain/HashChip'
import { PrimaryButton, SecondaryButton } from '#/components/domain/PrimaryButton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '#/components/ui/dialog'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'
import {
  firmarMensaje,
  LaWalletNoFirmo,
  type WalletDelNavegador,
  walletsInstaladas
} from '#/lib/walletDelNavegador'

/** Vincular y revocar la wallet propia (SPEC-902 G2-1). Donde está apagado, sin wallet, no se dibuja. */
export function MiWallet() {
  const { t, locale } = useTranslation()
  const queryClient = useQueryClient()
  const [instaladas, setInstaladas] = useState<WalletDelNavegador[] | null>(null)
  const [preguntando, setPreguntando] = useState(false)
  const { data } = useQuery(usuarioQueries.wallet())
  const alCambiar = () => invalidar(queryClient, invalidaciones.walletCambiada())

  const vincular = useMutation({
    mutationFn: async (id: string) => {
      const { message } = await api.requestWalletChallenge()
      return api.linkWallet(await firmarMensaje(id, message))
    },
    onSuccess: () => {
      setInstaladas(null)
      alCambiar()
    }
  })
  const revocar = useMutation({
    mutationFn: (id: string) => api.revokeWallet(id),
    onSettled: () => {
      setPreguntando(false)
      alCambiar()
    }
  })

  if (!data || !(data.enabled || data.wallet)) return null
  const { wallet } = data

  return (
    <article className={cn('flex flex-col gap-s3', CARD_SHELL)} data-testid="PROFILE-WALLET-001">
      <h2 className="flex items-center gap-s2 text-body font-bold text-text-primary">
        <Wallet className="size-icon-inline text-text-muted" aria-hidden="true" />
        {t('profile.wallet.title')}
      </h2>

      {wallet ? (
        <>
          <p className="text-body-sm text-text-secondary">
            {t('profile.wallet.linkedOn', { fecha: formatDate(wallet.createdAt, locale) })}
          </p>
          <div className="flex">
            <HashChip
              hash={wallet.address}
              label={t('profile.wallet.address')}
              copyLabel={t('hash.copy')}
              copiedLabel={t('hash.copied')}
            />
          </div>
          <SecondaryButton onClick={() => setPreguntando(true)}>
            {t('profile.wallet.revoke')}
          </SecondaryButton>
        </>
      ) : (
        <>
          <p className="text-body-sm text-text-secondary">{t('profile.wallet.helper')}</p>
          {instaladas === null ? (
            <SecondaryButton onClick={() => setInstaladas(walletsInstaladas())}>
              {t('profile.wallet.link')}
            </SecondaryButton>
          ) : instaladas.length === 0 ? (
            <>
              <p className="text-body-sm text-text-muted" role="status">
                {t('profile.wallet.none')}
              </p>
              <SecondaryButton onClick={() => setInstaladas(walletsInstaladas())}>
                {t('profile.wallet.searchAgain')}
              </SecondaryButton>
            </>
          ) : (
            instaladas.map(({ id, nombre }) => (
              <SecondaryButton
                key={id}
                onClick={() => vincular.mutate(id)}
                loading={vincular.isPending && vincular.variables === id}
                disabled={vincular.isPending}
              >
                {t('profile.wallet.linkWith', { nombre })}
              </SecondaryButton>
            ))
          )}
        </>
      )}

      {vincular.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t(
            vincular.error instanceof LaWalletNoFirmo
              ? 'profile.wallet.error.notSigned'
              : claveDeError(vincular.error, {
                  porCodigo: {
                    WALLET_LINK_FAILED: 'profile.wallet.error.WALLET_LINK_FAILED',
                    WALLET_IN_USE: 'profile.wallet.error.WALLET_IN_USE',
                    WALLET_ALREADY_LINKED: 'profile.wallet.error.WALLET_ALREADY_LINKED'
                  }
                })
          )}
        </p>
      ) : null}
      {revocar.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t(claveDeError(revocar.error))}
        </p>
      ) : null}

      {wallet ? (
        <Dialog open={preguntando} onOpenChange={setPreguntando}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="text-h2 font-bold text-text-primary">
                {t('profile.wallet.revokeTitle')}
              </DialogTitle>
              <DialogDescription className="text-body text-text-secondary">
                {t('profile.wallet.revokeBody')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-s2">
              <SecondaryButton onClick={() => setPreguntando(false)} disabled={revocar.isPending}>
                {t('common.cancel')}
              </SecondaryButton>
              <PrimaryButton onClick={() => revocar.mutate(wallet.id)} loading={revocar.isPending}>
                {t('profile.wallet.revoke')}
              </PrimaryButton>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </article>
  )
}
