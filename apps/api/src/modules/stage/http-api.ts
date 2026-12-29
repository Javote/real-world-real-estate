import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const StageLive = HttpApiBuilder.group(Api, "stage", (handlers) =>
  handlers
    .handle("detalle", ({ params }) => casos.detalle(params.id))
    .handle("actualizar", ({ params, payload }) =>
      CurrentUser.use((u) => casos.actualizar({ id: params.id, cambio: payload, actorId: u.id }))
    )
    .handle("transicionar", ({ params, payload }) =>
      CurrentUser.use((u) =>
        casos.transicionar({ id: params.id, a: payload.state, actorId: u.id, rol: u.role })
      )
    )
);
