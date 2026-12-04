import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import { ActualizarUsuario, CrearUsuario, Cuid, UsuarioCambiado, UsuarioResumen } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// La administración de usuarios es del admin y de nadie más, tampoco de su agente (`nunca`).
const SOLO_ADMIN: Guard = { roles: ["admin"], acceso: "soloRol" };

export const UsuarioNoEncontrado = errorDeclarado("NOT_FOUND", "User not found");

/** Alta, edición y baja de usuarios (BA3). La credencial va a `Account`, nunca a `User` (D-109). */
export class UsersApi extends HttpApiGroup.make("users")
  .add(
    HttpApiEndpoint.get("listar", "/users", { success: Schema.Array(UsuarioResumen) })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("crear", "/users", {
      payload: CrearUsuario,
      success: UsuarioCambiado.pipe(HttpApiSchema.status(201)),
      error: errorDeclarado("RESOURCE_ALREADY_EXISTS", "Resource already exists")
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("porId", "/users/:id", {
      params: { id: Cuid },
      success: UsuarioResumen,
      error: UsuarioNoEncontrado
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.patch("actualizar", "/users/:id", {
      params: { id: Cuid },
      payload: ActualizarUsuario,
      success: UsuarioCambiado,
      error: UsuarioNoEncontrado
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.delete("borrar", "/users/:id", {
      params: { id: Cuid },
      success: HttpApiSchema.NoContent
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion) {}
