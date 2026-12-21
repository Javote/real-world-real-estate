import type { TranslationKey } from '#/i18n/dictionary'
import type { useTranslation } from '#/i18n/useTranslation'

type Traducir = ReturnType<typeof useTranslation>['t']

/** Los `labels` de `DocumentCard`. */
export const etiquetasDeDocumento = (t: Traducir) => ({
  verified: t('status.verified'),
  pending: t('status.pending'),
  view: t('document.view'),
  download: t('document.download'),
  copy: t('hash.copy'),
  copied: t('hash.copied'),
  hashLabel: t('hash.label'),
  openProof: t('merkle.openProof')
})

/** Los `labels` de `TxidModal`. */
export const etiquetasDeTxid = (t: Traducir) => ({
  title: t('txidModal.title'),
  anchoredAtLabel: t('txidModal.anchoredAt'),
  txidLabel: t('hash.txidLabel'),
  openExplorer: t('txidModal.openExplorer'),
  copy: t('hash.copy'),
  copied: t('hash.copied')
})

/** Los `labels` de `ImageGalleryModal`. */
export const etiquetasDeGaleria = (t: Traducir, titulo: TranslationKey) => ({
  title: t(titulo),
  close: t('investor.gallery.close'),
  previous: t('investor.gallery.prev'),
  next: t('investor.gallery.next'),
  counter: (actual: number, total: number) =>
    t('investor.unit.galleryCounter', { actual: String(actual), total: String(total) })
})
