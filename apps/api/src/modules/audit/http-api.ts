import { Api } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const AuditLive = HttpApiBuilder.group(Api, "audit", (handlers) =>
  handlers
    .handle("registro", () => casos.registro())
    .handle("deLaReservaAlEscrow", () => casos.deLaReservaAlEscrow())
);
