import type { Esquemas } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { createId } from "../../db/id.js";
import type { Compilable } from "../../lib/kysely.js";
import { codigoDeRestriccion } from "../../middlewares/errorHandler.js";
import { guardarCredencial, hashearPassword, revocarSesiones } from "../../platform/credencial.js";
import { Audit } from "../../platform/servicios/audit.js";
import { Db } from "../../platform/servicios/db.js";
import { ERRORES, type ErrorDeApi } from "../../platform/servicios/errores.js";

type Resumen = typeof Esquemas.UsuarioResumen.Type;
type Cambiado = typeof Esquemas.UsuarioCambiado.Type;
type Alta = typeof Esquemas.CrearUsuario.Type;
type Cambios = typeof Esquemas.ActualizarUsuario.Type;

// Nunca la credencial: vive en `Account` (D-109).
const RESUMEN = ["id", "email", "role", "fullName", "isActive", "createdAt"] as const;
const CAMBIADO = ["id", "email", "role", "fullName", "isActive"] as const;

const hashear = (password: string) => Effect.promise(() => hashearPassword(password));

export const listar = Effect.fnUntraced(function* (): Effect.fn.Return<
  readonly Resumen[],
  never,
  Db
> {
  const db = yield* Db;
  return yield* db.consulta((k) =>
    k.selectFrom("User").select(RESUMEN).orderBy("createdAt", "desc").execute()
  );
});

export const porId = Effect.fnUntraced(function* (
  id: string
): Effect.fn.Return<Resumen, ErrorDeApi<"NOT_FOUND">, Db> {
  const db = yield* Db;
  const usuario = yield* db.consulta((k) =>
    k.selectFrom("User").select(RESUMEN).where("id", "=", id).executeTakeFirst()
  );
  if (!usuario) return yield* new ERRORES.NOT_FOUND();
  return usuario;
});

/** El usuario, su credencial y el audit, en un lote: un email repetido no deja nada a medias. */
export const crear = Effect.fnUntraced(function* (input: {
  alta: Alta;
  actorId: string;
}): Effect.fn.Return<Cambiado, ErrorDeApi<"RESOURCE_ALREADY_EXISTS">, Db | Audit> {
  const db = yield* Db;
  const audit = yield* Audit;
  const { email, password, role, fullName } = input.alta;
  const passwordHash = yield* hashear(password);
  const ahora = yield* DateTime.nowAsDate;
  const id = createId();

  const [[usuario]] = yield* db
    .enLote(
      db.kysely
        .insertInto("User")
        .values({ id, email, role, fullName, isActive: true, createdAt: ahora, updatedAt: ahora })
        .returning(CAMBIADO),
      guardarCredencial(db.kysely, id, passwordHash, ahora),
      audit.fila({
        actorUserId: input.actorId,
        action: "CREATE_USER",
        entityType: "User",
        entityId: id
      })
    )
    .pipe(
      Effect.catchDefect((defecto) =>
        codigoDeRestriccion(defecto) === "SQLITE_CONSTRAINT_UNIQUE"
          ? Effect.fail(new ERRORES.RESOURCE_ALREADY_EXISTS())
          : Effect.die(defecto)
      )
    );
  return usuario!;
});

/** Desactivar revoca las sesiones y cambiar la password pisa la credencial, en el lote del `UPDATE`. */
export const actualizar = Effect.fnUntraced(function* (input: {
  id: string;
  cambios: Cambios;
  actorId: string;
}): Effect.fn.Return<Cambiado, ErrorDeApi<"NOT_FOUND">, Db | Audit> {
  const db = yield* Db;
  const audit = yield* Audit;
  const { id, cambios } = input;

  const existe = yield* db.consulta((k) =>
    k.selectFrom("User").select("id").where("id", "=", id).executeTakeFirst()
  );
  if (!existe) return yield* new ERRORES.NOT_FOUND();

  const ahora = yield* DateTime.nowAsDate;
  const ademas: Compilable<unknown>[] = [];
  if (cambios.password !== undefined) {
    ademas.push(guardarCredencial(db.kysely, id, yield* hashear(cambios.password), ahora));
  }
  if (cambios.isActive === false) ademas.push(revocarSesiones(db.kysely, id));

  const { password: _password, ...columnas } = cambios;
  const [[usuario]] = yield* db.enLote(
    db.kysely
      .updateTable("User")
      .set({ ...columnas, updatedAt: ahora })
      .where("id", "=", id)
      .returning(CAMBIADO),
    ...ademas,
    audit.fila({
      actorUserId: input.actorId,
      action: "UPDATE_USER",
      entityType: "User",
      entityId: id
    })
  );
  return usuario!;
});

/** Sus sesiones, su credencial y el usuario. Un id que no existe no es error: no queda nada. */
export const borrar = Effect.fnUntraced(function* (input: {
  id: string;
  actorId: string;
}): Effect.fn.Return<void, never, Db | Audit> {
  const db = yield* Db;
  const audit = yield* Audit;
  yield* db.enLote(
    revocarSesiones(db.kysely, input.id),
    db.kysely.deleteFrom("Account").where("userId", "=", input.id),
    db.kysely.deleteFrom("User").where("id", "=", input.id),
    audit.fila({
      actorUserId: input.actorId,
      action: "DELETE_USER",
      entityType: "User",
      entityId: input.id
    })
  );
});
