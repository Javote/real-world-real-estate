import { Api } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const EncuestasLive = HttpApiBuilder.group(Api, "encuestas", (handlers) =>
  handlers
    .handle("responder", ({ params, payload }) =>
      casos.responder({ token: params.token, score: payload.score, comment: payload.comment })
    )
    .handle("resumen", () => casos.resumen(undefined))
);
