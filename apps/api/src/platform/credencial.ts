import bcrypt from "bcrypt";
import type { Database } from "../db/types.js";
import type { KyselyDb } from "../lib/kysely.js";

export const BCRYPT_COST = 10;

export const hashearPassword = (password: string) => bcrypt.hash(password, BCRYPT_COST);

/**
 * La credencial de email y password: una fila de `Account` por usuario (`providerId = 'credential'`),
 * la que verifica Better Auth al entrar. Devuelve la consulta sin ejecutar, para ir en un `enLote`.
 * Su id sale del usuario, como en la migración que la mudó: escribirla de nuevo pisa la password.
 */
export function guardarCredencial(
  ejecutor: KyselyDb<Database>,
  userId: string,
  passwordHash: string,
  ahora: Date = new Date()
) {
  const iso = ahora.toISOString();
  return ejecutor
    .insertInto("Account")
    .values({
      id: `acc_${userId}`,
      accountId: userId,
      providerId: "credential",
      userId,
      password: passwordHash,
      createdAt: iso,
      updatedAt: iso
    })
    .onConflict((oc) => oc.column("id").doUpdateSet({ password: passwordHash, updatedAt: iso }));
}

/** Corta toda sesión emitida del usuario: el próximo pedido con su token es 401. */
export function revocarSesiones(ejecutor: KyselyDb<Database>, userId: string) {
  return ejecutor.deleteFrom("Session").where("userId", "=", userId);
}
