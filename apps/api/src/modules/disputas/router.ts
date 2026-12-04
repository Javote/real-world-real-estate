import { implement } from "@orpc/server";
import { contrato } from "@plataforma/shared/contract";
import { guardOrpc } from "../../middlewares/guard-orpc.js";
import type { Contexto } from "../../platform/contexto.js";
import { correr } from "../../platform/servicios/correr.js";
import * as casos from "./casos.js";

const impl = implement(contrato.disputas).$context<Contexto>().use(guardOrpc);

// Con guard, `usuario` siempre está: sin sesión, `guardOrpc` ya contestó 401.
export const disputasRouter = impl.router({
  abrir: impl.abrir.handler(({ context, input }) =>
    correr(
      casos.abrir({ stageId: input.stageId, reason: input.reason, actorId: context.usuario!.id })
    )
  ),
  listar: impl.listar.handler(({ input }) =>
    correr(casos.listar({ projectId: input.projectId, status: input.status }))
  ),
  resolver: impl.resolver.handler(({ context, input, errors }) =>
    correr(
      casos.resolver({
        id: input.id,
        outcome: input.outcome,
        resolution: input.resolution,
        actorId: context.usuario!.id
      }),
      errors
    )
  )
});
