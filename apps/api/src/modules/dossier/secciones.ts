import type { DossierSection } from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { createId } from "../../db/id.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES, type ErrorDeApi } from "../../platform/servicios/errores.js";
import { documentoDe } from "../contratos/rules.js";
import * as q from "./queries.js";
import { artefactosDe, esperaAlNotary, masterHashDe, seccionesDe } from "./rules.js";

type Secciones = typeof Esquemas.SeccionesDelDossier.Type;

const leerFila = Effect.fnUntraced(function* (dossierId: string) {
  const [fila, contrato, constancias] = yield* Effect.all(
    [
      consulta((k) => q.dossierPorId(k, dossierId)),
      consulta((k) => q.contratoDelDossier(k, dossierId)),
      consulta((k) => q.constanciasDe(k, dossierId))
    ],
    { concurrency: "unbounded" }
  );
  if (!fila) return yield* new ERRORES.NOT_FOUND();
  const insumos = yield* consulta((k) => q.insumosDe(k, [fila]));
  const masterHash =
    fila.status === "signed"
      ? fila.masterHash
      : masterHashDe(artefactosDe(insumos.get(fila.unitId)!));
  return { fila, contrato, constancias, masterHash };
});

const respuesta = ({
  contrato,
  constancias,
  masterHash
}: Effect.Success<ReturnType<typeof leerFila>>): Secciones => ({
  contract: contrato
    ? {
        id: contrato.id,
        totalMinorUnits: contrato.totalMinorUnits,
        currency: contrato.currency,
        document: documentoDe(contrato)
      }
    : null,
  sections: seccionesDe(constancias, {
    masterHash,
    contractSha256: contrato?.sha256Hash ?? null
  })
});

export const leerSecciones = (dossierId: string) => leerFila(dossierId).pipe(Effect.map(respuesta));

const valeAhora = (secciones: Secciones, section: DossierSection) =>
  secciones.sections.some((s) => s.section === section && s.reviewedAt !== null && !s.outdated);

/**
 * El notario dice que revisó una sección, con lo que tenía a la vista. Repetirla no escribe nada. No firma
 * ni ancla: la firma del dossier es otro acto.
 */
export const revisarSeccion = Effect.fnUntraced(function* (input: {
  dossierId: string;
  notaryId: string;
  section: DossierSection;
  masterHash: string;
  contractSha256: string | null;
}): Effect.fn.Return<
  Secciones,
  ErrorDeApi<"NOT_FOUND" | "DOSSIER_CHANGED" | "DOSSIER_NOT_REVIEWABLE">,
  Db | Audit
> {
  const { dossierId, notaryId, section, masterHash, contractSha256 } = input;
  const db = yield* Db;
  const audit = yield* Audit;
  const visto = yield* leerFila(dossierId);
  if (visto.masterHash !== masterHash || (visto.contrato?.sha256Hash ?? null) !== contractSha256) {
    return yield* new ERRORES.DOSSIER_CHANGED();
  }
  const actual = respuesta(visto);
  if (valeAhora(actual, section)) return actual;
  if (!esperaAlNotary(visto.fila, masterHash)) return yield* new ERRORES.DOSSIER_NOT_REVIEWABLE();

  yield* db.enLote(
    q.dejarConstancia(db.kysely, {
      id: createId(),
      dossierId,
      section,
      masterHash,
      contractSha256,
      reviewedById: notaryId,
      reviewedAt: yield* DateTime.nowAsDate
    }),
    audit.siGano({
      actorUserId: notaryId,
      action: "REVIEW_DOSSIER_SECTION",
      entityType: "Dossier",
      entityId: dossierId,
      metadata: { section, masterHash, contractSha256 }
    })
  );

  const despues = respuesta(yield* leerFila(dossierId));
  // Otro lo firmó o lo rechazó entre la lectura y la escritura: la constancia no entró.
  if (!valeAhora(despues, section)) return yield* new ERRORES.DOSSIER_NOT_REVIEWABLE();
  return despues;
});
