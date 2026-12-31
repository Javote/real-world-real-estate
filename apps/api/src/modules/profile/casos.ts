import type { Esquemas } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { Audit } from "../../platform/servicios/audit.js";
import { Db } from "../../platform/servicios/db.js";

type Perfil = typeof Esquemas.Perfil.Type;
type Preferencias = typeof Esquemas.Preferencias.Type;
type CambioDePreferencias = typeof Esquemas.ActualizarPreferencias.Type;

// Nunca la credencial: vive en `Account`, y `User` no la tiene (D-109).
const COLUMNAS = [
  "id",
  "email",
  "role",
  "fullName",
  "isActive",
  "notificationPrefsJson",
  "createdAt",
  "updatedAt"
] as const;

const TODAS_EN_TRUE: Preferencias = {
  stage: true,
  document: true,
  release: true,
  signature: true,
  certificate: true
};

/** El perfil de quien pide. La sesión ya leyó al usuario: si no está, es un defecto. */
export const leer = Effect.fnUntraced(function* (
  userId: string
): Effect.fn.Return<Perfil, never, Db> {
  const db = yield* Db;
  return yield* db.consulta((k) =>
    k.selectFrom("User").select(COLUMNAS).where("id", "=", userId).executeTakeFirstOrThrow()
  );
});

/** Cambia el nombre, con su audit en el mismo lote. */
export const actualizar = Effect.fnUntraced(function* (input: {
  userId: string;
  fullName: string;
}): Effect.fn.Return<Perfil, never, Db | Audit> {
  const db = yield* Db;
  const audit = yield* Audit;
  const [[perfil]] = yield* db.enLote(
    db.kysely
      .updateTable("User")
      .set({ fullName: input.fullName, updatedAt: yield* DateTime.nowAsDate })
      .where("id", "=", input.userId)
      .returning(COLUMNAS),
    audit.fila({
      actorUserId: input.userId,
      action: "UPDATE_PROFILE",
      entityType: "User",
      entityId: input.userId
    })
  );
  return perfil!;
});

/** Suma lo que cambia a lo guardado y devuelve las cinco: lo que nunca se guardó es `true`. */
export const preferencias = Effect.fnUntraced(function* (input: {
  userId: string;
  cambios: CambioDePreferencias;
}): Effect.fn.Return<Preferencias, never, Db> {
  const db = yield* Db;
  const { notificationPrefsJson } = yield* db.consulta((k) =>
    k
      .selectFrom("User")
      .select("notificationPrefsJson")
      .where("id", "=", input.userId)
      .executeTakeFirstOrThrow()
  );
  const guardadas = notificationPrefsJson
    ? (JSON.parse(notificationPrefsJson) as Partial<Preferencias>)
    : {};
  const combinadas = { ...guardadas, ...input.cambios };
  const ahora = yield* DateTime.nowAsDate;

  yield* db.consulta((k) =>
    k
      .updateTable("User")
      .set({ notificationPrefsJson: JSON.stringify(combinadas), updatedAt: ahora })
      .where("id", "=", input.userId)
      .execute()
  );
  return { ...TODAS_EN_TRUE, ...combinadas };
});
