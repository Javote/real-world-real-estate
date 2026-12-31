import { useEffect, useRef } from 'react'
import { api } from '#/api/port'
import { bajarBlob } from './stageProgress'

export type Apertura =
  | { de: 'unidad' | 'etapa'; id: string }
  | { de: 'evidencia'; id: string; vista: 'document' | 'proof' }

function mandar(a: Apertura): Promise<void> {
  if ('vista' in a) return api.recordEvidenceOpen(a.id, a.vista)
  return a.de === 'unidad' ? api.recordUnitOpen(a.id) : api.recordStageOpen(a.id)
}

/**
 * Registra que alguien abrió algo a propósito. Se le pasa `null` hasta que el contenido
 * cargó: ni una precarga, ni un reintento, ni un pedido que falla lo dispara, y un refresco tampoco
 * lo repite. Cerrar y volver a abrir sí es otra apertura.
 *
 * Sin `catch`: si no se pudo registrar, Sentry se entera por el rechazo y la pantalla sigue igual.
 */
export function useRegistrarApertura(apertura: Apertura | null): void {
  const registrada = useRef<string | null>(null)
  const clave = apertura && JSON.stringify(apertura)

  useEffect(() => {
    if (registrada.current === clave) return
    registrada.current = clave
    if (clave) void mandar(JSON.parse(clave) as Apertura)
  }, [clave])
}

/** Baja el archivo y registra la descarga recién cuando llegó: es otra cosa que verlo en pantalla. */
export async function descargarEvidencia(evidencia: {
  id: string
  originalFilename: string
}): Promise<void> {
  bajarBlob(await api.downloadEvidence(evidencia.id), evidencia.originalFilename)
  await api.recordEvidenceOpen(evidencia.id, 'download')
}
