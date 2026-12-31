import { randomBytes } from "node:crypto";
import { type FirmaDeWallet, verificarWallet } from "@plataforma/cardano";
import type { Esquemas } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { createId } from "../../db/id.js";
import { anchorPortParaLeer } from "../../lib/anchor.js";
import { entorno } from "../../platform/config.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES, type ErrorDeApi } from "../../platform/servicios/errores.js";
import * as q from "./queries.js";

type Wallet = typeof Esquemas.Wallet.Type;

/** Cuánto espera el mensaje: lo que tarda una persona en leerlo y aprobarlo en su wallet. */
export const VIDA_DEL_MENSAJE_MS = 10 * 60 * 1000;

const esMainnet = () => entorno().CARDANO_NETWORK === "Mainnet";

const exigirAbierto = Effect.suspend(() =>
  entorno().FIRMAS_DE_PERSONAS ? Effect.void : Effect.fail(new ERRORES.WALLETS_DISABLED())
);

export const propia = (userId: string) =>
  consulta((k) => q.vigenteDe(k, userId)).pipe(
    Effect.map((wallet) => ({
      enabled: entorno().FIRMAS_DE_PERSONAS,
      wallet: wallet ?? null
    }))
  );

/**
 * El mensaje que la persona firma con su wallet. Dice para qué es y en qué red, porque la wallet se lo
 * muestra, y lleva un azar que no se repite. No es una transacción: no mueve fondos.
 */
export const pedirMensaje = Effect.fnUntraced(function* (
  userId: string
): Effect.fn.Return<{ message: string }, ErrorDeApi<"WALLETS_DISABLED">, Db> {
  yield* exigirAbierto;
  const db = yield* Db;
  const ahora = (yield* DateTime.nowAsDate).getTime();
  const red = esMainnet() ? "mainnet" : "testnet";
  const message = `PropNexus link-wallet v1 ${red} ${randomBytes(32).toString("hex")}`;
  yield* db.enLote(
    q.borrarVencidos(db.kysely, userId, ahora),
    db.kysely
      .insertInto("WalletChallenge")
      .values({ message, userId, expiresAt: ahora + VIDA_DEL_MENSAJE_MS })
  );
  return { message };
});

/**
 * Vincula la wallet que firmó el mensaje. El mensaje se consume en el mismo lote: no sirve dos veces. La
 * clave del operador no entra: con ella, el operador solo cumpliría la firma de otra persona.
 */
export const vincular = Effect.fnUntraced(function* (
  entrada: { userId: string; message: string } & FirmaDeWallet
): Effect.fn.Return<
  Wallet,
  ErrorDeApi<"WALLETS_DISABLED" | "WALLET_LINK_FAILED" | "WALLET_ALREADY_LINKED" | "WALLET_IN_USE">,
  Db | Audit
> {
  yield* exigirAbierto;
  const db = yield* Db;
  const audit = yield* Audit;
  const { userId, message } = entrada;
  const ahora = yield* DateTime.nowAsDate;

  const vivo = yield* db.consulta((k) =>
    q.mensajeVivo(k, { message, userId, ahora: ahora.getTime() })
  );
  if (!vivo) return yield* new ERRORES.WALLET_LINK_FAILED();
  const verificada = yield* Effect.promise(() => verificarWallet(entrada, message, esMainnet()));
  if (!verificada) return yield* new ERRORES.WALLET_LINK_FAILED();

  const [propiaVigente, deEsaClave, puerto] = yield* Effect.all(
    [
      db.consulta((k) => q.vigenteDe(k, userId)),
      db.consulta((k) => q.vigentePorClave(k, verificada.keyHash)),
      Effect.promise(anchorPortParaLeer)
    ],
    { concurrency: "unbounded" }
  );
  if (propiaVigente) return yield* new ERRORES.WALLET_ALREADY_LINKED();
  if (deEsaClave || puerto.operatorKeyHash === verificada.keyHash) {
    return yield* new ERRORES.WALLET_IN_USE();
  }

  const id = createId();
  const [, [wallet]] = yield* db.enLote(
    q.consumirMensaje(db.kysely, message),
    q.vincular(db.kysely, { id, userId, ...verificada, createdAt: ahora }),
    audit.siGano({
      actorUserId: userId,
      action: "LINK_WALLET",
      entityType: "User",
      entityId: userId,
      metadata: { walletId: id }
    })
  );
  // Otro pedido consumió el mensaje entre la lectura y el lote.
  if (!wallet) return yield* new ERRORES.WALLET_LINK_FAILED();
  return wallet;
});

/** Se puede siempre, también con la función apagada. La fila queda: los hilos que la nombran no cambian. */
export const revocar = Effect.fnUntraced(function* (entrada: {
  userId: string;
  id: string;
}): Effect.fn.Return<void, ErrorDeApi<"NOT_FOUND">, Db | Audit> {
  const db = yield* Db;
  const audit = yield* Audit;
  const [revocadas] = yield* db.enLote(
    q.revocar(db.kysely, { ...entrada, ahora: yield* DateTime.nowAsDate }),
    audit.siGano({
      actorUserId: entrada.userId,
      action: "REVOKE_WALLET",
      entityType: "User",
      entityId: entrada.userId,
      metadata: { walletId: entrada.id }
    })
  );
  if (revocadas.length === 0) return yield* new ERRORES.NOT_FOUND();
});
