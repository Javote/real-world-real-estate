import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import { Cuid, OpcionesDeRegistro, Passkey, RespuestaDeRegistro, ROLES } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// Las passkeys de cada uno: el filtro es el usuario de la sesión. Ninguna es de un agente (`nunca`):
// una passkey es una persona frente a su dispositivo (D-112).
const LAS_SUYAS: Guard = {
  roles: [...ROLES],
  acceso: { scopeEnQuery: "Passkey.userId = usuario" }
};

/** Las passkeys con que cada uno firma su evidencia (D-112, SPEC-901 F4). */
export class PasskeysApi extends HttpApiGroup.make("passkeys")
  .add(
    HttpApiEndpoint.get("listar", "/passkeys", { success: Schema.Array(Passkey) })
      .annotate(ReglaDeAcceso, LAS_SUYAS)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("opcionesDeRegistro", "/passkeys/registration-options", {
      success: OpcionesDeRegistro
    })
      .annotate(ReglaDeAcceso, LAS_SUYAS)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("registrar", "/passkeys", {
      payload: RespuestaDeRegistro,
      success: Passkey.pipe(HttpApiSchema.status(201)),
      error: errorDeclarado("PASSKEY_REGISTRATION_FAILED", "The passkey could not be verified")
    })
      .annotate(ReglaDeAcceso, LAS_SUYAS)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.delete("revocar", "/passkeys/:id", {
      params: { id: Cuid },
      success: HttpApiSchema.NoContent,
      error: errorDeclarado("NOT_FOUND", "Passkey not found")
    })
      .annotate(ReglaDeAcceso, LAS_SUYAS)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion) {}
