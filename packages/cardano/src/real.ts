import {
  calculateMinLovelaceFromUTxO,
  type LucidEvolution,
  mintingPolicyToId,
  type Network,
  paymentCredentialOf,
  type TxBuilder,
  type UTxO
} from "@lucid-evolution/lucid";
import {
  firmasSuficientes,
  plazoVencido,
  type StageDatum,
  type StagePolicy,
  type StageState
} from "@plataforma/shared";
import { Effect, Schedule } from "effect";
import {
  type Blueprint,
  findBlueprintPath,
  loadBlueprint,
  type StageScriptRefs,
  stageScriptRefs
} from "./blueprint";
import {
  decodeStageDatum,
  encodeAdvanceRedeemer,
  encodeInitRedeemer,
  encodeStageDatum
} from "./codec";
import {
  type AdvanceThreadInput,
  type AnchorNetwork,
  type AnchorPort,
  type AnchorProof,
  type AnchorReceipt,
  AnchorRejectedError,
  type CommitmentAnchorInput,
  causaDeFondo,
  EVIDENCE_METADATA_LABEL,
  type LiveThread,
  type MetadataAnchorReceipt,
  type OpenThreadInput,
  type OutputRef
} from "./port";

export const THREAD_MIN_LOVELACE = 2_000_000n;

// El datum más grande que va a tener un hilo: completo, con root y una fecha de 8 bytes.
const ROOT_MAS_LARGO = "f".repeat(64);

// Más de 300 s pasa el safe zone de la era en un devnet y el nodo responde PastHorizon.
export const VALIDITY_WINDOW_MS = 3 * 60 * 1000;

// El nodo valida la ventana contra el slot del último bloque, no contra su reloj.
export const TIP_LAG_MARGIN_MS = 2 * 60 * 1000;

export const PENDING_UTXO_TTL_MS = 3 * 60 * 1000;

export const CONSULTA_TIMEOUT_MS = 10 * 1000;

// La cota inferior que ve el validador es el comienzo de un slot: hasta 1 s antes de la pedida.
export const SLOT_MS = 1000;

// Koios reparte `submittx` entre nodos: la tx que gasta el vuelto de la anterior puede caer en uno que
// todavía no vio a la madre, y el nodo contesta "All inputs are spent". Es la misma tx firmada:
// reenviarla no duplica nada.
export const KOIOS_REENVIOS = 6;
export const KOIOS_ESPERA_REENVIO_MS = 5 * 1000;
const ENTRADAS_QUE_EL_NODO_NO_VE = /All inputs are spent/;

/** Reenvía mientras el nodo no vea las entradas; cualquier otro rechazo sale en el acto. */
export function enviarReintentando(enviar: () => Promise<string>): Effect.Effect<string, unknown> {
  return Effect.tryPromise({ try: enviar, catch: (error) => error }).pipe(
    Effect.retry({
      while: (error) => ENTRADAS_QUE_EL_NODO_NO_VE.test(String(error)),
      schedule: Schedule.spaced(KOIOS_ESPERA_REENVIO_MS),
      times: KOIOS_REENVIOS
    })
  );
}

export interface ConsultaDeHora {
  proveedor: "Blockfrost" | "Koios";
  url: string;
  init: RequestInit;
  /** El status con el que el proveedor dice que no conoce la transacción. */
  desconocida?: number;
  /** De la respuesta, la hora del bloque de cada TXID, en segundos. Sin bloque todavía, sin hora. */
  segundos(cuerpo: unknown): [txid: string, hora: number | null | undefined][];
}

/** Lo que Koios contestó en un pedido, medido con 50 (0,9 s) el 2026-12-31: lo mismo que toma el barrido. */
export const KOIOS_TXIDS_POR_PEDIDO = 50;

/**
 * La hora del bloque de cada TXID según el proveedor, en ms, en un solo pedido. El plazo cubre también la
 * lectura del cuerpo.
 */
export function consultarHoras(
  txids: readonly string[],
  { proveedor, url, init, desconocida, segundos }: ConsultaDeHora
): Effect.Effect<Map<string, number>, Error> {
  const cuales = txids.length === 1 ? txids[0] : `${txids.length} transacciones`;
  return Effect.tryPromise({
    try: async (signal) => {
      const res = await fetch(url, { ...init, signal });
      if (res.status === desconocida) return new Map<string, number>();
      if (!res.ok) throw new Error(`${proveedor} respondió ${res.status}`);
      return new Map(
        segundos(await res.json()).flatMap(([txid, hora]): [string, number][] =>
          typeof hora === "number" ? [[txid, hora * 1000]] : []
        )
      );
    },
    catch: (cause) =>
      new Error(`No se pudo consultar ${cuales} en ${proveedor}: ${causaDeFondo(cause)}`, { cause })
  }).pipe(
    Effect.timeoutOrElse({
      duration: CONSULTA_TIMEOUT_MS,
      orElse: () =>
        Effect.fail(
          new Error(`${proveedor} no contestó en ${CONSULTA_TIMEOUT_MS}ms al consultar ${cuales}`)
        )
    })
  );
}

/** v1, el script de los hilos del piloto; v2, el de los hilos con política (D-112). */
export type ScriptVersion = "v1" | "v2";

export interface ReferenceScriptPublication {
  version: ScriptVersion;
  outputRef: OutputRef;
  txid: string | null;
  lovelace: bigint;
}

export interface LucidAnchorOptions {
  lucid: LucidEvolution;
  network: Network;
  blueprint?: Blueprint;
  /** El script v2 (D-112): el de los hilos con política. Por defecto, `contracts/plutus.json`. */
  blueprintV2?: Blueprint;
  validityWindowMs?: number;
  tipLagMarginMs?: number;
  pendingUtxoTtlMs?: number;
  now?: () => number;
  blockfrost?: { url: string; apiKey: string };
  koios?: { url: string };
}

export class LucidAnchorAdapter implements AnchorPort {
  readonly mode = "real" as const;

  readonly network: AnchorNetwork;

  readonly walletAddress: string;

  private readonly lucid: LucidEvolution;
  // v1 es el script de los hilos del piloto; v2, el de los hilos con política. Conviven (D-112).
  private readonly refs: StageScriptRefs;
  private readonly refsV2: StageScriptRefs;
  private readonly now: () => number;

  private readonly validityWindowMs: number;
  private readonly tipLagMarginMs: number;
  private readonly pendingUtxoTtlMs: number;
  private readonly blockfrost: { url: string; apiKey: string } | undefined;
  private readonly koios: { url: string } | undefined;

  private cola: Promise<unknown> = Promise.resolve();

  private readonly salidasPendientes = new Map<OutputRef, UTxO>();

  private venceLaVistaLocal: number | null = null;

  private readonly referenceUtxos: Record<ScriptVersion, UTxO | null>;

  private constructor(config: {
    lucid: LucidEvolution;
    refs: StageScriptRefs;
    refsV2: StageScriptRefs;
    walletAddress: string;
    network: AnchorNetwork;
    now: () => number;
    validityWindowMs: number;
    tipLagMarginMs: number;
    pendingUtxoTtlMs: number;
    blockfrost: { url: string; apiKey: string } | undefined;
    koios: { url: string } | undefined;
    referenceUtxos: Record<ScriptVersion, UTxO | null>;
  }) {
    this.lucid = config.lucid;
    this.network = config.network;
    this.refs = config.refs;
    this.refsV2 = config.refsV2;
    this.walletAddress = config.walletAddress;
    this.now = config.now;
    this.validityWindowMs = config.validityWindowMs;
    this.tipLagMarginMs = config.tipLagMarginMs;
    this.pendingUtxoTtlMs = config.pendingUtxoTtlMs;
    this.blockfrost = config.blockfrost;
    this.koios = config.koios;
    this.referenceUtxos = config.referenceUtxos;
  }

  get address(): string {
    return this.refs.address;
  }

  get policyId(): string {
    return this.refs.policyId;
  }

  get addressV2(): string {
    return this.refsV2.address;
  }

  get operatorKeyHash(): string {
    return this.refs.adminKeyHash;
  }

  static async create(options: LucidAnchorOptions): Promise<LucidAnchorAdapter> {
    const walletAddress = await options.lucid.wallet().address();
    const adminKeyHash = paymentCredentialOf(walletAddress).hash;
    const refs = stageScriptRefs(
      adminKeyHash,
      options.network,
      options.blueprint ?? loadBlueprint()
    );
    const refsV2 = stageScriptRefs(
      adminKeyHash,
      options.network,
      options.blueprintV2 ?? loadBlueprint(findBlueprintPath(undefined, "plutus.json"))
    );

    const referenceUtxos = await buscarReferenceScripts(options.lucid, walletAddress, {
      v1: refs.policyId,
      v2: refsV2.policyId
    });

    return new LucidAnchorAdapter({
      lucid: options.lucid,
      refs,
      refsV2,
      walletAddress,
      network: options.network,
      now: options.now ?? (() => Date.now()),
      validityWindowMs: options.validityWindowMs ?? VALIDITY_WINDOW_MS,
      tipLagMarginMs: options.tipLagMarginMs ?? TIP_LAG_MARGIN_MS,
      pendingUtxoTtlMs: options.pendingUtxoTtlMs ?? PENDING_UTXO_TTL_MS,
      blockfrost: options.blockfrost,
      koios: options.koios,
      referenceUtxos
    });
  }

  async openThread({ datum }: OpenThreadInput): Promise<AnchorReceipt> {
    const refs = this.refsDe(datum);
    const unit = this.unitOf(datum);

    return this.enCola(async () =>
      this.reciboDelHilo(
        refs,
        unit,
        await this.enviar(
          this.conElValidador(
            refs,
            this.lucid
              .newTx()
              .mintAssets({ [unit]: 1n }, encodeInitRedeemer())
              .pay.ToContract(
                refs.address,
                { kind: "inline", value: encodeStageDatum(datum) },
                { lovelace: this.lovelaceDelHilo(refs, datum, unit), [unit]: 1n }
              )
              .addSignerKey(this.adminKeyHash())
          )
        )
      )
    );
  }

  async advanceThread(input: AdvanceThreadInput): Promise<AnchorReceipt> {
    return this.enCola(() => this.avanzar(input));
  }

  async findLiveThread(stageRef: string): Promise<LiveThread | null> {
    const porVersion = await Promise.all(
      [this.refsV2, this.refs].map((refs) =>
        this.lucid.utxosAtWithUnit(refs.address, `${refs.policyId}${stageRef}`)
      )
    );
    for (const [vivo] of porVersion) {
      if (vivo?.datum) {
        return {
          outputRef: `${vivo.txHash}#${vivo.outputIndex}`,
          datum: decodeStageDatum(vivo.datum)
        };
      }
    }
    return null;
  }

  private async avanzar({ outputRef, previous, next }: AdvanceThreadInput): Promise<AnchorReceipt> {
    const refs = this.refsDe(previous);
    const utxo = await this.utxoAt(outputRef, refs.address, this.unitOf(previous));
    const now = this.now();

    const completion =
      next.state === "Completed"
        ? { evidenceRoot: next.evidenceRoot, now: next.completedAt }
        : null;

    const origen = this.lucid.slotToUnixTime(0);
    const desde = Math.max(
      origen,
      (completion ? Math.min(now, completion.now) : now) - this.tipLagMarginMs
    );
    const hasta = Math.max(now, completion?.now ?? now) + this.validityWindowMs;

    if (previous.policy) this.exigirFirmas(previous.policy, next.state, desde);

    const enviado = await this.enviar(
      this.conElValidador(
        refs,
        this.lucid
          .newTx()
          .collectFrom([utxo], encodeAdvanceRedeemer({ to: next.state, completion }))
          .pay.ToContract(
            refs.address,
            { kind: "inline", value: encodeStageDatum(next) },
            utxo.assets
          )
          .addSignerKey(this.adminKeyHash())
          .validFrom(desde)
          .validTo(hasta)
      )
    );

    this.salidasPendientes.delete(outputRef);
    return this.reciboDelHilo(refs, this.unitOf(next), enviado);
  }

  /**
   * El operador es la única clave que firma (D-112: piloto con admin). Si la política pide otras,
   * la transacción no puede salir; si solo alcanza el respaldo, la cota inferior —que es lo que el
   * validador mira— tiene que haber pasado el plazo, con un slot de margen.
   */
  private exigirFirmas(politica: StagePolicy, hacia: StageState, desde: number): void {
    const operador = [this.adminKeyHash()];
    if (firmasSuficientes(politica, hacia, operador, false)) return;
    if (!firmasSuficientes(politica, hacia, operador, true)) {
      throw new AnchorRejectedError(
        `La política del stage pide firmas que el operador no tiene para ir a ${hacia}`,
        "POLICY_SIGNERS_MISSING"
      );
    }
    if (!plazoVencido(politica.deadline, desde - SLOT_MS)) {
      throw new AnchorRejectedError(
        "Solo el respaldo puede firmar, y el plazo del stage todavía no venció",
        "POLICY_DEADLINE_NOT_REACHED"
      );
    }
  }

  async firmaElOperador(politica: StagePolicy, hacia: StageState): Promise<boolean> {
    const desde = Math.max(this.lucid.slotToUnixTime(0), this.now() - this.tipLagMarginMs);
    return firmasSuficientes(
      politica,
      hacia,
      [this.adminKeyHash()],
      plazoVencido(politica.deadline, desde - SLOT_MS)
    );
  }

  async anchorCommitment({
    sha256,
    reference
  }: CommitmentAnchorInput): Promise<MetadataAnchorReceipt> {
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      throw new AnchorRejectedError(`No es un SHA-256 en hex: ${sha256}`, "BAD_EVIDENCE_HASH");
    }
    if (reference.length > 64) {
      throw new AnchorRejectedError("La ref no entra en un string de metadata", "REF_TOO_LONG");
    }

    const { txid } = await this.enCola(() =>
      this.enviar(
        this.lucid.newTx().attachMetadata(EVIDENCE_METADATA_LABEL, { h: sha256, r: reference })
      )
    );
    return { txid, status: "Pending" };
  }

  async publishReferenceScript(version: ScriptVersion): Promise<ReferenceScriptPublication> {
    return this.enCola(async () => {
      const refs = version === "v2" ? this.refsV2 : this.refs;
      const yaEsta = (
        await buscarReferenceScripts(this.lucid, this.walletAddress, {
          v1: this.refs.policyId,
          v2: this.refsV2.policyId
        })
      )[version];
      if (yaEsta) {
        this.referenceUtxos[version] = yaEsta;
        return {
          version,
          outputRef: `${yaEsta.txHash}#${yaEsta.outputIndex}`,
          txid: null,
          // `Assets` (@lucid-evolution/core-types) trae `lovelace` siempre: no es opcional.
          lovelace: yaEsta.assets.lovelace!
        };
      }

      const { salidas, txid } = await this.enviar(
        this.lucid.newTx().pay.ToAddressWithData(this.walletAddress, undefined, undefined, {
          ...refs.script
        })
      );

      const publicado = salidas.find(
        (salida) => salida.scriptRef && mintingPolicyToId(salida.scriptRef) === refs.policyId
      );
      if (!publicado) {
        throw new Error(
          `La transacción ${txid} se envió pero no dejó ninguna salida con el validador adentro.`
        );
      }

      this.referenceUtxos[version] = publicado;
      return {
        version,
        outputRef: `${publicado.txHash}#${publicado.outputIndex}`,
        txid,
        lovelace: publicado.assets.lovelace!
      };
    });
  }

  referenceScriptOutputRef(version: ScriptVersion): OutputRef | null {
    const utxo = this.referenceUtxos[version];
    return utxo ? `${utxo.txHash}#${utxo.outputIndex}` : null;
  }

  async verify(txid: string): Promise<AnchorProof | null> {
    const confirmado = await this.lucid.awaitTx(txid);
    if (!confirmado) return null;
    return this.threadProof(txid);
  }

  async confirmedAt(txid: string, signal?: AbortSignal): Promise<number | null> {
    return (await this.horasDeBloque([txid], signal)).get(txid) ?? null;
  }

  get txidsPorPedido(): number {
    return this.koios ? KOIOS_TXIDS_POR_PEDIDO : 1;
  }

  async horasDeBloque(
    txids: readonly string[],
    signal?: AbortSignal
  ): Promise<Map<string, number>> {
    const consulta = this.consultaDeHoras(txids);
    if (!consulta) return new Map();
    return Effect.runPromise(consultarHoras(txids, consulta), { signal });
  }

  private consultaDeHoras(txids: readonly string[]): ConsultaDeHora | null {
    if (this.koios) {
      return {
        proveedor: "Koios",
        url: `${this.koios.url}/tx_info`,
        // `tx_info` sin las partes pesadas; la que no conoce no viene en la lista.
        init: {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            _tx_hashes: txids,
            _inputs: false,
            _metadata: false,
            _assets: false,
            _withdrawals: false,
            _certs: false,
            _scripts: false,
            _bytecode: false
          })
        },
        segundos: (cuerpo) =>
          (cuerpo as { tx_hash: string; tx_timestamp?: number }[]).map((tx) => [
            tx.tx_hash,
            tx.tx_timestamp
          ])
      };
    }
    if (this.blockfrost) {
      // De a uno (`txidsPorPedido`): su API no acepta una lista.
      const txid = txids[0]!;
      return {
        proveedor: "Blockfrost",
        url: `${this.blockfrost.url}/txs/${txid}`,
        init: { headers: { project_id: this.blockfrost.apiKey } },
        desconocida: 404,
        segundos: (cuerpo) => [[txid, (cuerpo as { block_time?: number }).block_time]]
      };
    }
    return null;
  }

  async awaitConfirmation(txid: string): Promise<AnchorProof> {
    const proof = await this.verify(txid);
    if (!proof) {
      throw new AnchorRejectedError(`La transacción ${txid} no confirmó`, "NOT_CONFIRMED");
    }
    return proof;
  }

  private adminKeyHash(): string {
    return this.refs.adminKeyHash;
  }

  /**
   * El valor del hilo no puede cambiar nunca (lo exige el validador), y el datum crece al completar
   * (el root). Por eso se acuña con el mínimo del ledger para su forma final, o con
   * `THREAD_MIN_LOVELACE` si alcanza: con la política de v2, no alcanza (D-105, D-112).
   */
  private lovelaceDelHilo(refs: StageScriptRefs, datum: StageDatum, unit: string): bigint {
    const final: StageDatum = {
      ...datum,
      state: "Completed",
      evidenceRoot: ROOT_MAS_LARGO,
      completedAt: Number.MAX_SAFE_INTEGER
    };
    const minimo = calculateMinLovelaceFromUTxO(
      this.lucid.config().protocolParameters!.coinsPerUtxoByte,
      {
        txHash: "0".repeat(64),
        outputIndex: 0,
        address: refs.address,
        assets: { lovelace: THREAD_MIN_LOVELACE * 10n, [unit]: 1n },
        datum: encodeStageDatum(final)
      }
    );
    return minimo > THREAD_MIN_LOVELACE ? minimo : THREAD_MIN_LOVELACE;
  }

  /** Un hilo se acuña y se avanza con el script de su versión: con política, v2. */
  private refsDe(datum: StageDatum): StageScriptRefs {
    return datum.policy ? this.refsV2 : this.refs;
  }

  private unitOf(datum: StageDatum): string {
    return `${this.refsDe(datum).policyId}${datum.stageRef}`;
  }

  private async utxoAt(outputRef: OutputRef, direccion: string, unit: string): Promise<UTxO> {
    const forma = /^([0-9a-f]{64})#(\d+)$/.exec(outputRef);
    if (!forma) {
      throw new AnchorRejectedError(`outputRef mal formado: ${outputRef}`, "BAD_OUTPUT_REF");
    }
    const txHash = forma[1] as string;
    const index = forma[2] as string;

    // Primero lo que este proceso envió y el proveedor todavía no indexó.
    const local = this.salidasPendientes.get(outputRef);
    if (local) return local;

    // Por el token en la dirección del script y no con `utxosByOutRef`: el de Koios no decodifica el `tx_info` de
    // una tx con `collateral_output`, y toda tx del validador lo tiene.
    const outputIndex = Number.parseInt(index, 10);
    const utxo = (await this.lucid.utxosAtWithUnit(direccion, unit)).find(
      (u) => u.txHash === txHash && u.outputIndex === outputIndex
    );

    if (!utxo) {
      throw new AnchorRejectedError(`No existe el UTxO ${outputRef}`, "UNKNOWN_THREAD");
    }
    return utxo;
  }

  private enCola<T>(trabajo: () => Promise<T>): Promise<T> {
    const turnoDe = async () => {
      // Antes del trabajo: `utxoAt()` lee la vista local antes de construir nada.
      this.caducarVistaLocal();
      return trabajo();
    };

    const turno = this.cola.then(turnoDe, turnoDe);
    // La cola guarda una promesa que nunca rechaza: un rechazo sin manejar mata el proceso.
    this.cola = turno.then(
      () => undefined,
      () => undefined
    );
    return turno;
  }

  private async enviar(tx: TxBuilder): Promise<{ txid: string; salidas: UTxO[] }> {
    // `chain()` y no `complete()`: devuelve el vuelto que encadena el próximo envío.
    const [utxosDeLaWallet, salidas, firmable] = await tx.chain({
      presetWalletInputs: await this.entradasDeLaWallet()
    });
    const firmada = await firmable.sign.withWallet().complete();
    const txid = this.koios
      ? await Effect.runPromise(enviarReintentando(() => firmada.submit()))
      : await firmada.submit();

    this.anotarLoEnviado(utxosDeLaWallet, salidas);
    return { txid, salidas };
  }

  // El token y no la dirección: cualquiera puede pagarle al script, solo el validador acuña el token.
  private reciboDelHilo(
    refs: StageScriptRefs,
    unit: string,
    { txid, salidas }: { txid: string; salidas: UTxO[] }
  ): AnchorReceipt {
    const hilo = salidas.find(
      (salida) => salida.address === refs.address && (salida.assets[unit] ?? 0n) > 0n
    );
    if (!hilo) {
      throw new Error(`La transacción ${txid} se envió pero no dejó el hilo en el script.`);
    }
    return { txid, outputRef: `${hilo.txHash}#${hilo.outputIndex}`, status: "Pending" };
  }

  // Sin el reference script de su versión publicado, el validador viaja adentro de la transacción.
  private conElValidador(refs: StageScriptRefs, tx: TxBuilder): TxBuilder {
    const referencia = this.referenceUtxos[refs === this.refsV2 ? "v2" : "v1"];
    return referencia ? tx.readFrom([referencia]) : tx.attach.Script(refs.script);
  }

  private async entradasDeLaWallet(): Promise<UTxO[]> {
    const todas = await this.lucid.wallet().getUtxos();
    // Gastar el UTxO del reference script lo borra; Lucid no lo excluye en un anclaje por metadata.
    return todas.filter((utxo) => !utxo.scriptRef);
  }

  private anotarLoEnviado(utxosDeLaWallet: UTxO[], salidas: UTxO[]): void {
    this.lucid.overrideUTxOs(utxosDeLaWallet);

    for (const salida of salidas) {
      if (salida.address === this.refs.address || salida.address === this.refsV2.address) {
        this.salidasPendientes.set(`${salida.txHash}#${salida.outputIndex}`, salida);
      }
    }

    this.venceLaVistaLocal = this.now() + this.pendingUtxoTtlMs;
  }

  private caducarVistaLocal(): void {
    if (this.venceLaVistaLocal === null || this.now() < this.venceLaVistaLocal) return;

    this.salidasPendientes.clear();
    this.venceLaVistaLocal = null;
    this.lucid.clearUTxOOverride();
  }

  // `verify` no sabe el stage: primero algún token de la policy, y el exacto recién con el datum.
  private async threadProof(txid: string): Promise<AnchorProof | null> {
    for (const refs of [this.refsV2, this.refs]) {
      const utxos = await this.lucid.utxosAt(refs.address);
      const vivo = utxos.find(
        (u) =>
          u.txHash === txid && Object.keys(u.assets).some((unit) => unit.startsWith(refs.policyId))
      );
      if (!vivo?.datum) continue;

      // El token tiene que ser el del stage que dice el datum, y de la versión de esta dirección.
      const datum = decodeStageDatum(vivo.datum);
      if (this.refsDe(datum) !== refs || (vivo.assets[this.unitOf(datum)] ?? 0n) === 0n) {
        return null;
      }

      return {
        txid,
        outputRef: `${vivo.txHash}#${vivo.outputIndex}`,
        blockTimestamp: await this.confirmedAt(txid),
        datum
      };
    }
    return null;
  }
}

async function buscarReferenceScripts(
  lucid: LucidEvolution,
  walletAddress: string,
  scriptHashes: Record<ScriptVersion, string>
): Promise<Record<ScriptVersion, UTxO | null>> {
  const utxos = await lucid.utxosAt(walletAddress);
  const conElScript = (hash: string) =>
    utxos.find((utxo) => utxo.scriptRef && mintingPolicyToId(utxo.scriptRef) === hash) ?? null;
  return { v1: conElScript(scriptHashes.v1), v2: conElScript(scriptHashes.v2) };
}
