import { Schema, SchemaTransformation } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { ERROR_CODES } from "../errors";
import { PROJECT_COVER_MAX_FILE_BYTES } from "../evidence-rules";
import { errorDeclarado } from "./errores";
import {
  AnclarDocumento,
  AvanceDeLaEtapa,
  BuscarDireccion,
  CrearProyectoDelDeveloper,
  Cuid,
  DocumentoDelDeveloper,
  FiltroDeDocumentos,
  FiltroDelHistorial,
  KpisDelDeveloper,
  OnChainEvent,
  PaginaDelHistorial,
  PorCursor,
  PortadaCargada,
  ProyectoConAvance,
  ProyectoCreado,
  ProyectoDelDeveloper,
  PuntoEncontrado,
  queryConSuTipo,
  SubirPortada
} from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, Idempotencia, Publico, ReglaDeAcceso } from "./seguridad";

const ROLES: Guard = { roles: ["admin", "developer"], acceso: "soloRol" };
const loSuyo = (scopeEnQuery: string): Guard => ({ ...ROLES, acceso: { scopeEnQuery } });
const SUS_PROYECTOS = loSuyo("projectScope(developer)");
const SU_DEVELOPER: Guard = {
  ...ROLES,
  acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
};
const DEL_DOCUMENTO: Guard = {
  ...ROLES,
  acceso: {
    proyecto: { via: "Evidence", param: "evidenceId", en: "body", nombre: "Document" },
    membresias: ["developer"]
  }
};

const ESTRICTO = { errors: "all", onExcessProperty: "error" } as const;

/** Sin lugar en la cuota diaria de anclajes: el único error que dice cuál es el tope (SPEC-701 R4). */
export class CuotaDeAnclajesAgotada extends Schema.TaggedError<CuotaDeAnclajesAgotada>()(
  "CuotaDeAnclajesAgotada",
  { quota: Schema.Int }
) {}

const { status: STATUS_SIN_CUOTA } = ERROR_CODES.ANCHOR_QUOTA_EXCEEDED;
const CableSinCuota = Schema.Struct({
  defined: Schema.Literal(true),
  code: Schema.Literal("ANCHOR_QUOTA_EXCEEDED"),
  status: Schema.Literal(STATUS_SIN_CUOTA),
  message: Schema.String,
  data: Schema.Struct({ quota: Schema.Int.check(Schema.isGreaterThan(0)) })
});
export const SinCuotaEnElCable = CableSinCuota.pipe(
  Schema.decodeTo(
    CuotaDeAnclajesAgotada,
    SchemaTransformation.transform<
      typeof CuotaDeAnclajesAgotada.Encoded,
      typeof CableSinCuota.Type
    >({
      decode: ({ data }) => ({ _tag: "CuotaDeAnclajesAgotada", quota: data.quota }),
      encode: ({ quota }) => ({
        defined: true,
        code: "ANCHOR_QUOTA_EXCEEDED",
        status: STATUS_SIN_CUOTA,
        message: "Daily anchoring quota exceeded",
        data: { quota }
      })
    })
  )
).annotate({ httpApiStatus: STATUS_SIN_CUOTA });

/** Lo más grande que se recibe por una portada, con aire para los headers de la parte. */
export const TOPE_DE_LA_PORTADA = PROJECT_COVER_MAX_FILE_BYTES + 1024 * 1024;

// El tope exacto lo pone `recibirArchivos`: el parser cuenta los headers de cada parte.
const Portada = SubirPortada.pipe(
  HttpApiSchema.asMultipartStream({
    maxParts: 20,
    maxFieldSize: 64 * 1024,
    maxFileSize: PROJECT_COVER_MAX_FILE_BYTES + 64 * 1024,
    maxTotalSize: TOPE_DE_LA_PORTADA
  })
);

/** El handler manda el tipo real de la imagen: JPEG o PNG. */
const Imagen = Schema.Uint8Array.pipe(
  HttpApiSchema.asUint8Array({ contentType: "application/octet-stream" })
);

/** Los proyectos de quien construye: el alta con sus anclajes, el avance, los documentos y la portada. */
export class DeveloperApi extends HttpApiGroup.make("developer")
  .add(
    HttpApiEndpoint.get("proyectos", "/developer/projects", {
      success: Schema.Array(ProyectoConAvance)
    })
      .annotate(ReglaDeAcceso, SUS_PROYECTOS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.post("crear", "/developer/projects", {
      payload: CrearProyectoDelDeveloper,
      success: ProyectoCreado.pipe(HttpApiSchema.status(201)),
      error: [
        errorDeclarado("PROJECT_CREATION_CLOSED", "Project creation is closed for now"),
        errorDeclarado("RESOURCE_ALREADY_EXISTS", "Resource already exists"),
        errorDeclarado("STAGE_POLICY_INVALID", "The stage policy cannot be applied"),
        SinCuotaEnElCable
      ]
    })
      .middleware(Idempotencia)
      .annotate(ReglaDeAcceso, ROLES)
      .annotate(ClaseDeLaRuta, "ancla")
      .annotate(HttpApi.PayloadParseOptions, ESTRICTO)
  )
  .add(
    HttpApiEndpoint.get("proyecto", "/developer/projects/:id", {
      params: { id: Cuid },
      success: ProyectoDelDeveloper
    })
      .annotate(ReglaDeAcceso, SU_DEVELOPER)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("avance", "/developer/progress", {
      success: Schema.Array(AvanceDeLaEtapa)
    })
      .annotate(ReglaDeAcceso, SUS_PROYECTOS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("documentos", "/developer/documents", {
      query: FiltroDeDocumentos,
      success: Schema.Array(DocumentoDelDeveloper)
    })
      .annotate(ReglaDeAcceso, SUS_PROYECTOS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.post("anclarDocumento", "/developer/documents", {
      payload: AnclarDocumento,
      success: [OnChainEvent.pipe(HttpApiSchema.status(201)), OnChainEvent]
    })
      .annotate(ReglaDeAcceso, DEL_DOCUMENTO)
      .annotate(ClaseDeLaRuta, "ancla")
      .annotate(HttpApi.PayloadParseOptions, ESTRICTO)
  )
  .add(
    HttpApiEndpoint.get("historial", "/developer/audit-log", {
      query: FiltroDelHistorial,
      success: PaginaDelHistorial
    })
      .annotate(ReglaDeAcceso, loSuyo("auditScope(developer)"))
      .annotate(ClaseDeLaRuta, "lectura")
      .annotate(OpenApi.Transform, queryConSuTipo(PorCursor))
  )
  .add(
    HttpApiEndpoint.get("kpis", "/developer/kpis", { success: KpisDelDeveloper })
      .annotate(ReglaDeAcceso, loSuyo("projectScope(cualquier membresía)"))
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("geocodificar", "/developer/geocode", {
      query: BuscarDireccion,
      success: PuntoEncontrado,
      error: errorDeclarado("GEOCODER_UNAVAILABLE", "The geocoding service is not available")
    })
      .annotate(ReglaDeAcceso, ROLES)
      .annotate(ClaseDeLaRuta, "lectura")
      .annotate(OpenApi.Transform, queryConSuTipo(BuscarDireccion.fields))
  )
  .add(
    HttpApiEndpoint.put("cargarPortada", "/developer/projects/:id/cover", {
      params: { id: Cuid },
      payload: Portada,
      success: PortadaCargada,
      error: [
        errorDeclarado("LIMIT_FILE_SIZE", "File too large"),
        errorDeclarado("UNSUPPORTED_FILE_TYPE", "The cover must be a JPEG or PNG image")
      ]
    })
      .annotate(ReglaDeAcceso, SU_DEVELOPER)
      .annotate(ClaseDeLaRuta, "libre")
  )
  .middleware(Autorizacion)
  .add(
    HttpApiEndpoint.get("portada", "/public/projects/:id/cover", {
      params: { id: Cuid },
      // La versión que pide la web: cambia la URL y con eso la caché. No se lee.
      query: { v: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(64))) },
      success: Imagen,
      error: errorDeclarado("NOT_FOUND", "Cover not found")
    })
      .middleware(Publico)
      .annotate(ReglaDeAcceso, { sinSesion: true })
      .annotate(ClaseDeLaRuta, "nunca")
  ) {}
