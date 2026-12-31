import { Api } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const MetricasLive = HttpApiBuilder.group(Api, "metricas", (handlers) =>
  handlers
    .handle("completitud", ({ query }) =>
      casos.completitud(query.projectId ? [query.projectId] : undefined)
    )
    .handle("piloto", ({ query }) => casos.piloto(query.projectIds?.split(",")))
);
