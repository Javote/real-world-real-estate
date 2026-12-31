import type { Database } from "../../db/types.js";
import { type Kysely, sql } from "../../lib/kysely.js";

type K = Kysely<Database>;

export const vigenteDe = (k: K, userId: string) =>
  k
    .selectFrom("Wallet")
    .select(["id", "address", "createdAt"])
    .where("userId", "=", userId)
    .where("revokedAt", "is", null)
    .executeTakeFirst();

export const vigentePorClave = (k: K, keyHash: string) =>
  k
    .selectFrom("Wallet")
    .select("id")
    .where("keyHash", "=", keyHash)
    .where("revokedAt", "is", null)
    .executeTakeFirst();

export const borrarVencidos = (k: K, userId: string, ahora: number) =>
  k.deleteFrom("WalletChallenge").where("userId", "=", userId).where("expiresAt", "<=", ahora);

export const mensajeVivo = (k: K, mensaje: { message: string; userId: string; ahora: number }) =>
  k
    .selectFrom("WalletChallenge")
    .select("message")
    .where("message", "=", mensaje.message)
    .where("userId", "=", mensaje.userId)
    .where("expiresAt", ">", mensaje.ahora)
    .executeTakeFirst();

export const consumirMensaje = (k: K, message: string) =>
  k.deleteFrom("WalletChallenge").where("message", "=", message);

type Nueva = { id: string; userId: string; keyHash: string; address: string; createdAt: Date };

/** Va detrás de `consumirMensaje` en el lote: entra solo si el mensaje todavía estaba. */
export function vincular(k: K, nueva: Nueva) {
  const columnas = Object.keys(nueva) as (keyof Nueva)[];
  return k
    .insertInto("Wallet")
    .columns(columnas)
    .expression(
      k
        .selectNoFrom((eb) => columnas.map((c) => eb.val(nueva[c]).as(c)))
        .where(sql<boolean>`changes() = 1`)
    )
    .returning(["id", "address", "createdAt"]);
}

export const revocar = (k: K, wallet: { id: string; userId: string; ahora: Date }) =>
  k
    .updateTable("Wallet")
    .set({ revokedAt: wallet.ahora })
    .where("id", "=", wallet.id)
    .where("userId", "=", wallet.userId)
    .where("revokedAt", "is", null)
    .returning("id");
