import { Context, Schema, SchemaTransformation } from "effect";
import { HttpApiMiddleware, HttpApiSecurity } from "effect/http-api";
import type { UserRole } from "../auth";
import type { ClaseDeAgente, Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";

/** Lo que hoy es `meta.guard`: la regla de D-088, como anotación del endpoint. */
export class ReglaDeAcceso extends Context.Service<ReglaDeAcceso, Guard>()(
  "@plataforma/shared/ReglaDeAcceso"
) {}

/** Lo que hoy es `meta.agente` (SPEC-701 R2). Sin anotación, la clase es `nunca`. */
export class ClaseDeLaRuta extends Context.Service<ClaseDeLaRuta, ClaseDeAgente>()(
  "@plataforma/shared/ClaseDeLaRuta"
) {}

/** Quién pide, para el handler: lo provee el middleware de `Autorizacion`. */
export class CurrentUser extends Context.Service<
  CurrentUser,
  { readonly id: string; readonly role: UserRole }
>()("@plataforma/shared/CurrentUser") {}

type Issue = { readonly path: ReadonlyArray<PropertyKey>; readonly message: string };

/**
 * Los errores del guard, con el cuerpo que manda oRPC hoy para los que el contrato no declara:
 * `{ defined: false, code, status, message }`, y `data.issues` en el 400 de validación. Cada uno con
 * su tag: el 404 del guard no es el que declara el endpoint. Un caso puede fallar con ellos cuando su
 * error es de estos: `codigo` viaja en `data.code`, el motivo de un 400 que la web distingue.
 */
function errorDelGuard<const Tag extends string, const C extends string, const S extends number>(
  tag: Tag,
  code: C,
  status: S
) {
  class ErrorDelGuard extends Schema.TaggedError<ErrorDelGuard>()(tag, {
    message: Schema.String,
    codigo: Schema.optional(Schema.String),
    issues: Schema.optional(
      Schema.Array(
        Schema.Struct({
          path: Schema.Array(Schema.Union([Schema.String, Schema.Int])),
          message: Schema.String
        })
      )
    )
  }) {}

  const Cable = Schema.Struct({
    defined: Schema.Literal(false),
    code: Schema.Literal(code),
    status: Schema.Literal(status),
    message: Schema.String,
    data: Schema.optional(
      Schema.Struct({
        code: Schema.optional(Schema.String),
        issues: Schema.optional(
          Schema.Array(
            Schema.Struct({
              path: Schema.Array(Schema.Union([Schema.String, Schema.Int])),
              message: Schema.String
            })
          )
        )
      })
    )
  });

  const EnElCable = Cable.pipe(
    Schema.decodeTo(
      ErrorDelGuard,
      SchemaTransformation.transform<typeof ErrorDelGuard.Encoded, typeof Cable.Type>({
        decode: (cable) => ({
          _tag: tag,
          message: cable.message,
          ...(cable.data?.issues && { issues: cable.data.issues }),
          ...(cable.data?.code && { codigo: cable.data.code })
        }),
        encode: (error) => ({
          defined: false,
          code,
          status,
          message: error.message,
          ...(error.issues && { data: { issues: error.issues } }),
          ...(error.codigo && { data: { code: error.codigo } })
        })
      })
    )
  ).annotate({ httpApiStatus: status });

  return { Clase: ErrorDelGuard, EnElCable };
}

export const SinSesion = errorDelGuard("SinSesion", "UNAUTHORIZED", 401);
export const Prohibido = errorDelGuard("Prohibido", "FORBIDDEN", 403);
export const NoEncontradoPorElGuard = errorDelGuard("NoEncontradoPorElGuard", "NOT_FOUND", 404);
export const PedidoInvalido = errorDelGuard("PedidoInvalido", "BAD_REQUEST", 400);

export type Issues = ReadonlyArray<Issue>;

/**
 * `authenticate` + `authorize`, para un endpoint del HttpApi. Corre antes del
 * decode de params y payload: 401 antes que 403, y 403 antes que 400.
 */
export class Autorizacion extends HttpApiMiddleware.Service<
  Autorizacion,
  { provides: CurrentUser; requires: never }
>()("@plataforma/shared/Autorizacion", {
  security: { bearerAuth: HttpApiSecurity.bearer },
  error: [
    SinSesion.EnElCable,
    Prohibido.EnElCable,
    NoEncontradoPorElGuard.EnElCable,
    PedidoInvalido.EnElCable
  ]
}) {}

/**
 * El alta acepta `Idempotency-Key` (SPEC-701 R3): la misma clave con el mismo cuerpo devuelve la primera
 * respuesta en vez de crear otra vez. Va en el endpoint, adentro de `Autorizacion`: la clave es de cada
 * usuario.
 */
export class Idempotencia extends HttpApiMiddleware.Service<
  Idempotencia,
  { provides: never; requires: CurrentUser }
>()("@plataforma/shared/Idempotencia", {
  error: [
    PedidoInvalido.EnElCable,
    errorDeclarado(
      "IDEMPOTENCY_KEY_REUSED",
      "Idempotency-Key was already used for another request"
    ),
    errorDeclarado(
      "IDEMPOTENCY_IN_PROGRESS",
      "A request with this Idempotency-Key is still in progress"
    )
  ]
}) {}

/**
 * Lo público (`{ sinSesion: true }`): sin sesión ni usuario, y con el 400 del decode en la forma de
 * oRPC, como el de `Autorizacion`. El 401 es el del login con credenciales que no entran; va acá y
 * no en el endpoint para que el OpenAPI lo nombre una sola vez (el link del dossier lo declara sin
 * darlo nunca).
 */
export class Publico extends HttpApiMiddleware.Service<Publico>()("@plataforma/shared/Publico", {
  error: [SinSesion.EnElCable, PedidoInvalido.EnElCable]
}) {}
