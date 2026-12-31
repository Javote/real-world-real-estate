import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { invalidaciones, invalidar } from '#/api/queries'
import { DocumentoDelContrato } from '#/components/DocumentoDelContrato'
import { ListaDeArtefactos } from '#/components/DossierArtifacts'
import { SecondaryButton } from '#/components/domain/PrimaryButton'
import { formatCurrency, formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'

type Dossier = Awaited<ReturnType<typeof api.getDossier>>
type Secciones = Awaited<ReturnType<typeof api.getDossierSections>>
type Seccion = Secciones['sections'][number]

const TEST_ID = {
  identity: 'NOT-SECTION-IDENTITY-001',
  legal: 'NOT-SECTION-LEGAL-002',
  financial: 'NOT-SECTION-FINANCIAL-003'
} as const satisfies Record<Seccion['section'], string>

/** Qué quedó dicho de una sección: quién la revisó y cuándo, o que cambió después. Nunca "verificada" (D-026). */
function Constancia({ seccion }: { seccion: Seccion }) {
  const { t, locale } = useTranslation()
  if (!seccion.reviewedAt) {
    return <p className="text-body-sm text-text-muted">{t('notary.section.notReviewed')}</p>
  }
  const quien = {
    nombre: seccion.reviewedBy ?? '',
    fecha: formatDate(seccion.reviewedAt, locale)
  }
  return (
    <p className="text-body-sm text-text-secondary">
      {t(seccion.outdated ? 'notary.section.outdated' : 'notary.section.reviewed', quien)}
    </p>
  )
}

/** La revisión del dossier por secciones (M2-D1 §Notary, captura 52). */
export function SeccionesDelNotario({
  dossier,
  secciones,
  puedeRevisar
}: {
  dossier: Dossier
  secciones: Secciones
  puedeRevisar: boolean
}) {
  const { t, locale } = useTranslation()
  const queryClient = useQueryClient()
  const { contract } = secciones

  // Van los hashes que la pantalla muestra: la constancia es de lo que se vio (D-026).
  const revisar = useMutation({
    mutationFn: (section: Seccion['section']) =>
      api.reviewDossierSection(dossier.id, {
        section,
        masterHash: dossier.masterHash,
        contractSha256: contract?.document?.sha256Hash ?? null
      }),
    onSettled: () => invalidar(queryClient, invalidaciones.seccionRevisada(dossier.id))
  })

  const contenido: Record<Seccion['section'], ReactNode> = {
    identity: (
      <p className="text-body-sm text-text-secondary">{t('notary.section.identity.helper')}</p>
    ),
    legal: (
      <>
        <h3 className="text-body-sm font-bold text-text-primary">{t('contract.document.title')}</h3>
        {contract?.document ? (
          <DocumentoDelContrato
            contrato={{ id: contract.id, unitReference: dossier.unitReference }}
            documento={contract.document}
            confirmado="contract.document.confirmedOn"
            bajar={api.downloadNotaryContractDocument}
          />
        ) : (
          <p className="text-body-sm text-text-muted">{t('notary.section.legal.noContract')}</p>
        )}
        <h3 className="text-body-sm font-bold text-text-primary">
          {t('notary.section.legal.artifacts')}
        </h3>
        <ListaDeArtefactos artifacts={dossier.artifacts.filter((a) => a.kind !== 'release')} />
      </>
    ),
    financial: (
      <>
        {contract ? (
          <p className="flex items-center justify-between gap-s3 text-body-sm text-text-muted">
            {t('notary.section.financial.total')}
            <span className="font-bold text-text-primary">
              {formatCurrency(contract.totalMinorUnits, contract.currency, locale)}
            </span>
          </p>
        ) : null}
        <h3 className="text-body-sm font-bold text-text-primary">
          {t('notary.section.financial.releases')}
        </h3>
        <ListaDeArtefactos
          artifacts={dossier.artifacts.filter((a) => a.kind === 'release')}
          vacio="notary.section.financial.noReleases"
        />
      </>
    )
  }

  return secciones.sections.map((seccion) => (
    <article
      key={seccion.section}
      className={cn('flex flex-col gap-s3', CARD_SHELL)}
      data-testid={TEST_ID[seccion.section]}
    >
      <h2 className="text-body font-bold text-text-primary">
        {t(`notary.section.${seccion.section}.title`)}
      </h2>
      {contenido[seccion.section]}
      <Constancia seccion={seccion} />
      {puedeRevisar && (!seccion.reviewedAt || seccion.outdated) ? (
        <SecondaryButton
          onClick={() => revisar.mutate(seccion.section)}
          loading={revisar.isPending && revisar.variables === seccion.section}
          disabled={revisar.isPending}
        >
          {t('notary.section.review')}
        </SecondaryButton>
      ) : null}
      {revisar.isError && revisar.variables === seccion.section ? (
        <p className="text-body-sm text-danger" role="alert">
          {t(
            claveDeError(revisar.error, {
              porCodigo: { DOSSIER_CHANGED: 'notary.dossier.error.DOSSIER_CHANGED' }
            })
          )}
        </p>
      ) : null}
    </article>
  ))
}
