import { ERROR_CODES, type ErrorCode, esErrorCode } from "@plataforma/shared";
import { type Cause, Predicate, Schema } from "effect";

type Definicion<C extends ErrorCode> = (typeof ERROR_CODES)[C];

interface ErrorConCodigo<C extends ErrorCode> extends Cause.YieldableError {
  readonly _tag: C;
  readonly status: Definicion<C>["status"];
  readonly clave: Definicion<C>["clave"];
}

// El tag es el código: `Effect.catchTag("DOSSIER_CHANGED", …)` y el `errors[codigo]()` de oRPC hablan
// del mismo nombre. El status viaja también como anotación, para cuando lo sirva un HttpApi.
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
