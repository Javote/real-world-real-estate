import type { StageDatum, StagePolicy, StageState } from "@plataforma/shared";

export const ANCHOR_MODES = ["simulated", "real"] as const;
export type AnchorMode = (typeof ANCHOR_MODES)[number];

export type PortMode = AnchorMode | "disabled";

export const ANCHOR_NETWORKS = ["Mainnet", "Preprod", "Preview", "Custom", "Simulated"] as const;
export type AnchorNetwork = (typeof ANCHOR_NETWORKS)[number];

export type OutputRef = string;

export type AnchorStatus = "Pending" | "Confirmed";

export interface AnchorReceipt {
  txid: string;
  outputRef: OutputRef;
  status: AnchorStatus;
}

export interface AnchorProof {
  txid: string;
  outputRef: OutputRef;
  blockTimestamp: number | null;
  datum: StageDatum;
}

export interface OpenThreadInput {
  datum: StageDatum;
}

export interface AdvanceThreadInput {
  outputRef: OutputRef;
  previous: StageDatum;
  next: StageDatum;
}

export interface LiveThread {
  outputRef: OutputRef;
  datum: StageDatum;
}

export interface CommitmentAnchorInput {
  sha256: string;
  reference: string;
}

export interface MetadataAnchorReceipt {
  txid: string;
  status: AnchorStatus;
}

export const EVIDENCE_METADATA_LABEL = 1904;

export interface AnchorPort {
  readonly mode: PortMode;
  readonly network: AnchorNetwork | null;
  /**
   * La clave que firma toda transacción (el `admin` del script). Con ella se arma la política de
   * un stage del piloto (D-112); `null` si el anclaje está inhabilitado.
   */
  readonly operatorKeyHash: string | null;
  /**
   * Si el operador puede firmar solo, ahora, el paso a `hacia` de un hilo con esta política: con la
   * misma cota inferior que pondría la tx. La API lo pregunta antes de escribir la transición, para
   * no dejar el registro adelante de la cadena (D-112).
   */
  firmaElOperador(policy: StagePolicy, hacia: StageState): Promise<boolean>;
  openThread(input: OpenThreadInput): Promise<AnchorReceipt>;
  advanceThread(input: AdvanceThreadInput): Promise<AnchorReceipt>;
  findLiveThread(stageRef: string): Promise<LiveThread | null>;
  anchorCommitment(input: CommitmentAnchorInput): Promise<MetadataAnchorReceipt>;
  verify(txid: string): Promise<AnchorProof | null>;
  awaitConfirmation(txid: string): Promise<AnchorProof>;
  /** La hora del bloque, o `null` si la cadena no la conoce. `signal` corta la consulta en curso. */
  confirmedAt(txid: string, signal?: AbortSignal): Promise<number | null>;
  /** Cuántos TXID entran en un pedido de `horasDeBloque`: Koios acepta una lista; Blockfrost, uno. */
  readonly txidsPorPedido: number;
  /** La hora del bloque de cada TXID que la cadena conoce, en un solo pedido; los demás no están. */
  horasDeBloque(txids: readonly string[], signal?: AbortSignal): Promise<Map<string, number>>;
}

/** La configuración del anclaje está mal: reintentar no la arregla, al revés que una falla de la red. */
export class AnchorConfigError extends Error {
  override readonly name = "AnchorConfigError";
}

const CAUSA_DE_FIBER_FAILURE = Symbol.for("effect/Runtime/FiberFailure/Cause");

/**
 * El error de más adentro. Lucid envuelve el de la red en causas de Effect, y su mensaje dice
 * "Transport error" sin decir cuál fue (`ECONNRESET`, un DNS que no resuelve).
 */
export function causaDeFondo(error: unknown): string {
  let fondo = String(error);
  let actual = error as Record<PropertyKey, unknown> | null | undefined;
  for (let nivel = 0; nivel < 10 && actual && typeof actual === "object"; nivel++) {
    if (actual instanceof Error) {
      const { code } = actual as NodeJS.ErrnoException;
      fondo = code ? `${code}: ${actual.message}` : actual.message;
    }
    actual = (actual[CAUSA_DE_FIBER_FAILURE] ?? actual.cause ?? actual.error) as typeof actual;
  }
  return fondo;
}

export class AnchorRejectedError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
    this.name = "AnchorRejectedError";
  }
}
