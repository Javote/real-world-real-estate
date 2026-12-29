import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { DeLaReservaAlEscrow, FilaDelAudit } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// El registro entero, sin recorte por proyecto: solo el admin. Los de cada rol van en su módulo.
const SOLO_ADMIN: Guard = { roles: ["admin"], acceso: "soloRol" };

/** El registro de auditoría completo y lo que se mide sobre la cadena. */
export class AuditApi extends HttpApiGroup.make("audit")
  .add(
    HttpApiEndpoint.get("registro", "/audit-logs", { success: Schema.Array(FilaDelAudit) })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("deLaReservaAlEscrow", "/audit-logs/telemetry/reservation-to-escrow", {
      success: DeLaReservaAlEscrow
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion) {}
