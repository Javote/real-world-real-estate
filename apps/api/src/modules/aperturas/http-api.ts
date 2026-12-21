import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import { registrar } from "./casos.js";

export const AperturasLive = HttpApiBuilder.group(Api, "aperturas", (handlers) =>
  handlers
    .handle("unidad", ({ params }) =>
      CurrentUser.use((u) =>
        registrar({ actorUserId: u.id, entityType: "Unit", entityId: params.id, view: "timeline" })
      )
    )
    .handle("etapa", ({ params }) =>
      CurrentUser.use((u) =>
        registrar({ actorUserId: u.id, entityType: "Stage", entityId: params.id, view: "stage" })
      )
    )
    .handle("evidencia", ({ params, payload }) =>
      CurrentUser.use((u) =>
        registrar({
          actorUserId: u.id,
          entityType: "Evidence",
          entityId: params.id,
          view: payload.view
        })
      )
    )
);
