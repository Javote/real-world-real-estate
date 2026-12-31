import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import { mover } from "../stage/casos.js";
import * as casos from "./casos.js";

export const CertifierLive = HttpApiBuilder.group(Api, "certifier", (handlers) =>
  handlers
    .handle("kpis", () => CurrentUser.use(casos.kpis))
    .handle("asignaciones", () => CurrentUser.use(casos.asignaciones))
    .handle("etapa", ({ params }) => casos.etapa(params.id))
    .handle("certificar", ({ params }) =>
      CurrentUser.use((u) =>
        mover({
          stageId: params.id,
          to: "Completed",
          actorUserId: u.id,
          auditAction: "CERTIFY_STAGE"
        })
      )
    )
    .handle("observar", ({ params, payload }) =>
      CurrentUser.use((u) =>
        mover({
          stageId: params.id,
          to: "Observed",
          actorUserId: u.id,
          note: payload.note,
          auditAction: "OBSERVE_STAGE"
        })
      )
    )
    .handle("certificados", ({ query }) =>
      CurrentUser.use((u) =>
        casos.certificados({ usuario: u, limit: query.limit, cursor: query.cursor })
      )
    )
    .handle("invitaciones", () => CurrentUser.use((u) => casos.invitaciones(u.id)))
    .handle("aceptar", ({ params }) =>
      CurrentUser.use((u) => casos.aceptar({ id: params.id, actorId: u.id }))
    )
    .handle("rechazar", ({ params }) =>
      CurrentUser.use((u) => casos.rechazar({ id: params.id, actorId: u.id }))
    )
);
