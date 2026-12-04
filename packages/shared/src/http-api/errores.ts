import { type Cause, Predicate, Schema, SchemaTransformation } from "effect";
import { ERROR_CODES, type ErrorCode, esErrorCode } from "../errors";

type Definicion<C extends ErrorCode> = (typeof ERROR_CODES)[C];

export interface ErrorConCodigo<C extends ErrorCode> extends Cause.YieldableError {
  readonly _tag: C;
  readonly status: Definicion<C>["status"];
  readonly clave: Definicion<C>["clave"];
}

// El tag es el código: `Effect.catchTag("DOSSIER_CHANGED", …)` y el `errors[codigo]()` de oRPC hablan
// del mismo nombre, y el status viaja como anotación para el HttpApi.
function claseDe<const C extends ErrorCode>(codigo: C) {
  const { status, clave } = ERROR_CODES[codigo];
  return class extends Schema.TaggedError<ErrorConCodigo<C>>()(
    codigo,
    { message: Schema.optional(Schema.String) },
    { httpApiStatus: status }
  ) {
    readonly status: Definicion<C>["status"] = status;
    readonly clave: Definicion<C>["clave"] = clave;
  };
}

type Errores = { readonly [C in ErrorCode]: ReturnType<typeof claseDe<C>> };

/** Un error con tag por cada código de `ERROR_CODES`, con su mismo status y su misma clave. */
export const ERRORES = Object.fromEntries(
  (Object.keys(ERROR_CODES) as ErrorCode[]).map((codigo) => [codigo, claseDe(codigo)])
) as Errores;

export type ErrorDeApi<C extends ErrorCode = ErrorCode> = C extends ErrorCode
  ? InstanceType<Errores[C]>
  : never;

export function esErrorDeApi(valor: unknown): valor is ErrorDeApi {
  return (
    Predicate.hasProperty(valor, "_tag") &&
    esErrorCode(valor._tag) &&
    valor instanceof ERRORES[valor._tag]
  );
}

/**
 * Un error que el endpoint declara, con el cuerpo que manda oRPC hoy:
 * `{ defined: true, code, status, message }`. El `message` es el del contrato, salvo que el caso pase
 * otro; en el cable no hay `_tag`.
 */
export function errorDeclarado<const C extends ErrorCode>(codigo: C, message: string) {
  const Clase = ERRORES[codigo];
  const { status } = ERROR_CODES[codigo];
  const Cable = Schema.Struct({
    defined: Schema.Literal(true),
    code: Schema.Literal(codigo),
    status: Schema.Literal(status),
    message: Schema.String
  });
  return Cable.pipe(
    Schema.decodeTo(
      Clase,
      SchemaTransformation.transform<Errores[C]["Encoded"], typeof Cable.Type>({
        decode: (cable) => ({ _tag: codigo, message: cable.message }),
        encode: (error) => ({
          defined: true,
          code: codigo,
          status,
          message: error.message || message
        })
      })
    )
  ).annotate({ httpApiStatus: status });
}
