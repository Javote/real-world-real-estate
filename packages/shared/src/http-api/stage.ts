import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import {
  ActualizarEtapa,
  Cuid,
  Etapa,
  EtapaAnclada,
  EtapaConDetalle,
  ROLES,
  TransicionDeEtapa
} from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

const MIEMBROS: Guard = {
  roles: [...ROLES],
  acceso: {
    proyecto: { via: "Stage", param: "id" },
    membresias: ["developer", "buyer", "verifier"]
  }
};
const SU_DEVELOPER: Guard = {
  roles: ["admin", "developer"],
  acceso: { proyecto: { via: "Stage", param: "id" }, membresias: ["developer"] }
};

/** Por qué una transición no entra. La del certifier y la del developer son la misma FSM (D-020). */
export const ERRORES_DE_TRANSICION = [
  errorDeclarado("STAGE_TRANSITION_INVALID", "Invalid stage transition"),
  errorDeclarado(
    "STAGE_EVIDENCE_REQUIRED",
    "A validation-critical stage cannot be completed without evidence"
  ),
  errorDeclarado(
    "STAGE_EVIDENCE_UNATTRIBUTED",
    "A validation-critical stage cannot be completed without evidence"
  ),
  errorDeclarado(
    "STAGE_THREAD_BEHIND",
    "The on-chain thread is behind the registry; retry in a moment"
  ),
  errorDeclarado(
    "STAGE_POLICY_DEADLINE_NOT_REACHED",
    "The stage policy needs other signers until its deadline"
  )
] as const;

/** Una etapa de la obra: verla, corregirla y moverla. */
export class StageApi extends HttpApiGroup.make("stage")
  .add(
    HttpApiEndpoint.get("detalle", "/stages/:id", {
      params: { id: Cuid },
      success: EtapaConDetalle
    })
      .annotate(ReglaDeAcceso, MIEMBROS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.patch("actualizar", "/stages/:id", {
      params: { id: Cuid },
      payload: ActualizarEtapa,
      success: Etapa,
      error: errorDeclarado("STAGE_IDENTITY_IMMUTABLE", "Stage identity is immutable once anchored")
    })
      .annotate(ReglaDeAcceso, SU_DEVELOPER)
      .annotate(ClaseDeLaRuta, "libre")
  )
  .add(
    HttpApiEndpoint.patch("transicionar", "/stages/:id/state", {
      params: { id: Cuid },
      payload: TransicionDeEtapa,
      success: EtapaAnclada,
      error: [
        errorDeclarado(
          "STAGE_TRANSITION_FORBIDDEN",
          "Only a certifier can move a stage to Completed or Observed"
        ),
        ...ERRORES_DE_TRANSICION
      ]
    })
      .annotate(ReglaDeAcceso, SU_DEVELOPER)
      .annotate(ClaseDeLaRuta, "ancla")
      // Su cuerpo era `strictObject`; el de `actualizar` no: ahí una clave de más se ignora.
      .annotate(HttpApi.PayloadParseOptions, { errors: "all", onExcessProperty: "error" })
  )
  .middleware(Autorizacion) {}
