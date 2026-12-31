import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { errorDeclarado } from "./errores";
import { EncuestaRespondida, ResponderEncuesta, ResumenNps, TokenDelLink } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, Publico, ReglaDeAcceso } from "./seguridad";

/**
 * La encuesta NPS (SPEC-503). Se responde sin sesión a propósito: el link de la notificación tiene que
 * andar sin loguearse, y su limitador lo pone el montaje, delante del HttpApi.
 */
export class EncuestasApi extends HttpApiGroup.make("encuestas")
  .add(
    HttpApiEndpoint.post("responder", "/investor/surveys/:token/respond", {
      params: { token: TokenDelLink },
      payload: ResponderEncuesta,
      success: EncuestaRespondida,
      error: [
        errorDeclarado("NOT_FOUND", "Survey not found"),
        errorDeclarado("SURVEY_ALREADY_ANSWERED", "Survey already answered")
      ]
    })
      .middleware(Publico)
      .annotate(ReglaDeAcceso, { sinSesion: true })
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("resumen", "/admin/nps", { success: ResumenNps })
      .middleware(Autorizacion)
      .annotate(ReglaDeAcceso, { roles: ["admin"], acceso: "soloRol" })
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .annotate(HttpApi.PayloadParseOptions, { errors: "all", onExcessProperty: "error" }) {}
