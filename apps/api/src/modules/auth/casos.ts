import type { Esquemas } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import type { UserRole } from "../../db/types.js";
import { auth } from "../../platform/better-auth.js";
import { Audit } from "../../platform/servicios/audit.js";
import { Db } from "../../platform/servicios/db.js";

type Sesion = typeof Esquemas.SesionIniciada.Type;
type Yo = typeof Esquemas.Yo.Type;

/**
 * La sesión nueva, o `null` si las credenciales no entran. Better Auth paga el bcrypt también si el
 * email no existe: el tiempo no lo delata. Un usuario inactivo no llega a tener sesión (el hook de
 * `session.create`) y sale igual que una password mal. Otra respuesta suya es un 500.
 */
export const ingresar = Effect.fnUntraced(function* (credenciales: {
  email: string;
  password: string;
}): Effect.fn.Return<Sesion | null, never, Db | Audit> {
  const respuesta = yield* Effect.promise(() =>
    auth.api.signInEmail({ body: { ...credenciales, rememberMe: true }, asResponse: true })
  );
  if (respuesta.status === 401 || respuesta.status === 403) return null;
  const token = respuesta.headers.get("set-auth-token");
  if (!respuesta.ok || !token) {
    return yield* Effect.die(new Error(`signInEmail respondió ${respuesta.status}`));
  }

  const { user } = yield* Effect.promise(
    () =>
      respuesta.json() as Promise<{
        user: { id: string; email: string; role: UserRole; name: string };
      }>
  );

  const db = yield* Db;
  const audit = yield* Audit;
  yield* db.enLote(
    audit.fila({ actorUserId: user.id, action: "LOGIN", entityType: "User", entityId: user.id })
  );

  return {
    token,
    user: { id: user.id, email: user.email, role: user.role, fullName: user.name }
  };
});

/** Quién pide, o `null` si se borró entre el guard y esta lectura. */
export const yo = Effect.fnUntraced(function* (
  userId: string
): Effect.fn.Return<Yo | null, never, Db> {
  const db = yield* Db;
  const usuario = yield* db.consulta((k) =>
    k
      .selectFrom("User")
      .select(["id", "email", "role", "fullName", "isActive", "createdAt"])
      .where("id", "=", userId)
      .executeTakeFirst()
  );
  return usuario ?? null;
});
