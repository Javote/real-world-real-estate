import { implement } from "@orpc/server";
import { contrato } from "@plataforma/shared/contract";
import { guardOrpc } from "../../middlewares/guard-orpc.js";
import type { Contexto } from "../../platform/contexto.js";
import { correr } from "../../platform/servicios/correr.js";
import * as casos from "./casos.js";

const impl = implement(contrato.notificaciones).$context<Contexto>().use(guardOrpc);

// Con guard, `usuario` siempre está: sin sesión, `guardOrpc` ya contestó 401.
export const notificacionesRouter = impl.router({
  noLeidas: impl.noLeidas.handler(({ context }) => correr(casos.noLeidas(context.usuario!.id))),
  marcarLeida: impl.marcarLeida.handler(({ context, input, errors }) =>
    correr(casos.marcarLeida({ id: input.id, userId: context.usuario!.id }), errors)
  ),
  delInvestor: impl.delInvestor.handler(({ context, input }) =>
    correr(casos.delInvestor({ userId: context.usuario!.id, filtro: input }))
  )
});
