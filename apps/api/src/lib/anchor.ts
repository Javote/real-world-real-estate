import type { AnchorPort, LedgerStore, LedgerUtxo, OutputRef } from "@plataforma/cardano";
import {
  AnchorConfigError,
  causaDeFondo,
  createAnchorPort,
  DisabledAnchorAdapter
} from "@plataforma/cardano";
import type { StageDatum } from "@plataforma/shared";
import { Effect, Schedule } from "effect";
import { entorno } from "../platform/config.js";
import { db } from "./db.js";

class KyselyLedgerStore implements LedgerStore {
  async get(outputRef: OutputRef): Promise<LedgerUtxo | undefined> {
    const fila = await db
      .selectFrom("SimulatedLedgerUtxo")
      .selectAll()
      .where("outputRef", "=", outputRef)
      .executeTakeFirst();

    return fila ? KyselyLedgerStore.toUtxo(fila) : undefined;
  }

  async findLive(assetName: string): Promise<LedgerUtxo | undefined> {
    const fila = await db
      .selectFrom("SimulatedLedgerUtxo")
      .selectAll()
      .where("assetName", "=", assetName)
      .where("spentByTxid", "is", null)
      .executeTakeFirst();

    return fila ? KyselyLedgerStore.toUtxo(fila) : undefined;
  }

  async put(utxo: LedgerUtxo): Promise<void> {
    await db
      .insertInto("SimulatedLedgerUtxo")
      .values({
        outputRef: utxo.outputRef,
        assetName: utxo.assetName,
        datumJson: JSON.stringify(utxo.datum),
        spentByTxid: utxo.spentByTxid,
        createdAt: new Date()
      })
      .execute();
  }

  async markSpent(outputRef: OutputRef, spentByTxid: string): Promise<void> {
    await db
      .updateTable("SimulatedLedgerUtxo")
      .set({ spentByTxid })
      .where("outputRef", "=", outputRef)
      .execute();
  }

  async registrarBloque(txid: string, at: number): Promise<void> {
    await db
      .insertInto("SimulatedLedgerBlock")
      .values({ txid, blockAt: at })
      .onConflict((oc) => oc.column("txid").doNothing())
      .execute();
  }

  async bloqueDe(txid: string): Promise<number | undefined> {
    const fila = await db
      .selectFrom("SimulatedLedgerBlock")
      .select("blockAt")
      .where("txid", "=", txid)
      .executeTakeFirst();
    return fila?.blockAt;
  }

  private static toUtxo(fila: {
    outputRef: string;
    assetName: string;
    datumJson: string;
    spentByTxid: string | null;
  }): LedgerUtxo {
    return {
      outputRef: fila.outputRef,
      assetName: fila.assetName,
      datum: JSON.parse(fila.datumJson) as StageDatum,
      spentByTxid: fila.spentByTxid
    };
  }
}

let puerto: AnchorPort | null = null;
/** El último intento falló por algo que puede pasar solo (la red, un 429), no por la configuración. */
let reintentable = false;
let inicio: { conexion: Effect.Effect<AnchorPort>; arranque: Promise<AnchorPort> } | null = null;

export function motivoParaNoAnclar(): string | null {
  const { ANCHOR_MODE: modo, DATABASE_URL: url, CARDANO_NETWORK: red } = entorno();
  const esRemota = url.startsWith("libsql://") || url.includes(".turso.io");

  if (modo === "simulated" && esRemota) {
    return (
      "ANCHOR_MODE=simulated contra una base remota. El simulador escribe TXIDs falsos " +
      "marcados Confirmed que no se distinguen de los reales (regla 17, D-026). " +
      "Poné ANCHOR_MODE=real, o apuntá DATABASE_URL a una base local."
    );
  }

  if (red === "Mainnet" && (modo !== "real" || !esRemota)) {
    return (
      "CARDANO_NETWORK=Mainnet exige ANCHOR_MODE=real y una base remota: mainnet corre solo en " +
      "los servicios -mainnet, nunca en local ni en CI (D-013)."
    );
  }

  return null;
}

async function conectar(): Promise<AnchorPort> {
  const motivo = motivoParaNoAnclar();
  if (motivo) throw new AnchorConfigError(motivo);

  const env = entorno();
  return createAnchorPort({
    mode: env.ANCHOR_MODE,
    store: new KyselyLedgerStore(),
    blockfrostApiKey: env.BLOCKFROST_API_KEY,
    privateKey: env.SERVICE_WALLET_PRIVATE_KEY,
    network: env.CARDANO_NETWORK,
    blockfrostUrl: env.BLOCKFROST_URL,
    provider: env.CARDANO_PROVIDER
  });
}

function inhabilitar(error: unknown): AnchorPort {
  const motivo = error instanceof Error ? error.message : String(error);
  console.error(
    `[anchor] ANCLAJE INHABILITADO — la API arranca igual, pero todo anclaje va a fallar` +
      `${reintentable ? ` hasta que un reintento conecte.\n         Causa: ${causaDeFondo(error)}` : "."}\n` +
      `         Motivo: ${motivo}`
  );
  return new DisabledAnchorAdapter(motivo);
}

/**
 * Un intento de conectar, compartido por los que lo piden a la vez. Lo que conectó se guarda, y lo mal
 * configurado también; una falla de la red se olvida, y el próximo que lo pida prueba de nuevo (D-075).
 */
function crearConexion(): Effect.Effect<AnchorPort> {
  return Effect.tryPromise({ try: conectar, catch: (error) => error }).pipe(
    Effect.match({
      onSuccess: (conectado) => {
        if (reintentable) console.log("[anchor] ANCLAJE RECUPERADO");
        reintentable = false;
        puerto = conectado;
        return conectado;
      },
      onFailure: (error) => {
        reintentable = !(error instanceof AnchorConfigError);
        puerto = inhabilitar(error);
        return puerto;
      }
    }),
    Effect.cachedWithTTL(() => (reintentable ? 0 : "Infinity")),
    Effect.runSync
  );
}

/** Conecta, y si la red falla prueba de nuevo a 1, 2 y 4 segundos. */
export function initAnchorPort(): Promise<AnchorPort> {
  const conexion = crearConexion();
  const arranque = Effect.runPromise(
    conexion.pipe(
      Effect.repeat({
        while: () => reintentable,
        schedule: Schedule.exponential("1 second"),
        times: 3
      })
    )
  );
  inicio = { conexion, arranque };
  return arranque;
}

/**
 * Para quien ancla: espera a que termine el arranque (la API escucha antes, `server.ts`), y si quedó sin
 * conectar espera un intento más.
 */
export async function anchorPortListo(): Promise<AnchorPort> {
  if (!inicio) return anchorPort();
  await inicio.arranque;
  return reintentable ? Effect.runPromise(inicio.conexion) : anchorPort();
}

/** Para quien solo lee: espera el primer intento del arranque; los que siguen corren por detrás. */
export async function anchorPortParaLeer(): Promise<AnchorPort> {
  if (!inicio) return anchorPort();
  if (!puerto) return Effect.runPromise(inicio.conexion);
  if (reintentable) void Effect.runPromise(inicio.conexion);
  return puerto;
}

export function anchorPort(): AnchorPort {
  if (!puerto) {
    throw new Error(
      "El AnchorPort no está inicializado: falta `await initAnchorPort()` antes de usarlo."
    );
  }
  return puerto;
}
