import { z } from "zod";
import { sha256HexSchema } from "./hashes";
import { type StageState, stageStateSchema } from "./stage";

export const MAX_REF_BYTES = 32;

export const COMMITMENT_HEX_LENGTH = 64;

export const refSchema = z
  .string()
  .regex(/^[\x21-\x7e]+$/, "una ref solo puede ser ASCII imprimible sin espacios")
  .max(MAX_REF_BYTES);

export const commitmentSchema = z.union([z.literal(""), sha256HexSchema]);

/** 100 % en puntos básicos: el techo del peso de un stage (D-112). */
export const TOTAL_WEIGHT_BPS = 10_000;

export const keyHashSchema = z
  .string()
  .regex(/^[0-9a-f]{56}$/, "un VerificationKeyHash: 28 bytes en hex");

/**
 * Tope de claves por conjunto. El validador no lo pone; lo pone el datum, que tiene que entrar en un
 * output (cada clave son 30 bytes de CBOR) y en el mínimo del ledger que bloquea el hilo.
 */
export const MAX_FIRMANTES = 16;

/** Espejo de `valid_signer_set` de `fsm.ak`: umbral alcanzable y sin claves repetidas. */
export const signerSetSchema = z
  .strictObject({
    keys: z.array(keyHashSchema).min(1).max(MAX_FIRMANTES),
    threshold: z.number().int().min(1)
  })
  .refine((s) => s.threshold <= s.keys.length, {
    message: "el umbral no puede pasar la cantidad de claves",
    path: ["threshold"]
  })
  .refine((s) => new Set(s.keys).size === s.keys.length, {
    message: "una clave repetida inflaría el umbral",
    path: ["keys"]
  });

export type SignerSet = z.infer<typeof signerSetSchema>;

/** Espejo de `StagePolicy` y `valid_policy` de `fsm.ak` (D-112, `SPEC-901`). */
export const stagePolicySchema = z.strictObject({
  start: signerSetSchema,
  review: signerSetSchema,
  fallback: signerSetSchema,
  deadline: z.number().int().nonnegative(),
  weightBps: z.number().int().min(1).max(TOTAL_WEIGHT_BPS)
});

export type StagePolicy = z.infer<typeof stagePolicySchema>;

/** Sin `policy` es un datum de v1 (los hilos del piloto); con `policy`, de v2. */
export const stageDatumSchema = z.strictObject({
  projectRef: z.string().regex(/^([0-9a-f]{2})+$/),
  stageRef: z.string().regex(/^([0-9a-f]{2})+$/),
  sequenceOrder: z.number().int().positive(),
  validationCritical: z.boolean(),
  state: stageStateSchema,
  evidenceRoot: commitmentSchema,
  completedAt: z.number().int().nonnegative(),
  policy: stagePolicySchema.optional()
});

export type StageDatum = z.infer<typeof stageDatumSchema>;

export function refToHex(id: string): string {
  const ref = refSchema.parse(id);
  let hex = "";
  for (let i = 0; i < ref.length; i += 1) {
    hex += ref.charCodeAt(i).toString(16).padStart(2, "0");
  }
  return hex;
}

export function hexToRef(hex: string): string {
  if (!/^([0-9a-f]{2})+$/.test(hex) || hex.length > MAX_REF_BYTES * 2) {
    throw new Error(
      `hexToRef espera pares hex minúscula, de a lo sumo ${MAX_REF_BYTES} bytes, y llegó: ${hex}`
    );
  }
  let ref = "";
  for (let i = 0; i < hex.length; i += 2) {
    ref += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16));
  }
  return refSchema.parse(ref);
}

export interface StageDatumSource {
  id: string;
  projectId: string;
  sequenceOrder: number;
  validationCritical: boolean;
  state: StageState;
  evidenceRoot?: string | null;
  completedAt?: number | null;
  policy?: StagePolicy;
}

export function buildStageDatum(source: StageDatumSource): StageDatum {
  return stageDatumSchema.parse({
    ...(source.policy ? { policy: source.policy } : {}),
    projectRef: refToHex(source.projectId),
    stageRef: refToHex(source.id),
    sequenceOrder: source.sequenceOrder,
    validationCritical: source.validationCritical,
    state: source.state,
    evidenceRoot: source.evidenceRoot ?? "",
    completedAt: source.completedAt ?? 0
  });
}

export function isValidInitialDatum(datum: StageDatum): boolean {
  return (
    datum.state === "Pending" &&
    datum.evidenceRoot === "" &&
    datum.completedAt === 0 &&
    datum.sequenceOrder > 0 &&
    datum.projectRef.length > 0 &&
    datum.stageRef.length > 0 &&
    (datum.policy === undefined || stagePolicySchema.safeParse(datum.policy).success)
  );
}

export function canCompleteWithEvidence(
  validationCritical: boolean,
  evidenceRoot: string
): boolean {
  return !validationCritical || evidenceRoot.length === COMMITMENT_HEX_LENGTH;
}

/**
 * Los firmantes que se guardan de un stage (`StagePolicy.signers`). Un conjunto que no se dice es
 * el operador: así lo guardado no depende de qué wallet firme en cada entorno.
 */
export const firmantesDeLaEtapaSchema = z.strictObject({
  start: signerSetSchema.optional(),
  review: signerSetSchema.optional(),
  fallback: signerSetSchema.optional()
});

export type FirmantesDeLaEtapa = z.infer<typeof firmantesDeLaEtapaSchema>;

/** La política del datum: los firmantes guardados, con el operador donde no se dijo nada. */
export function politicaDeLaEtapa(
  firmantes: FirmantesDeLaEtapa,
  operador: string,
  { weightBps, deadline = 0 }: { weightBps: number; deadline?: number }
): StagePolicy {
  const delOperador = { keys: [operador], threshold: 1 };
  return stagePolicySchema.parse({
    start: firmantes.start ?? delOperador,
    review: firmantes.review ?? delOperador,
    fallback: firmantes.fallback ?? delOperador,
    deadline,
    weightBps
  });
}

/** La política de un stage cuyos tres conjuntos son una sola clave: la del piloto (D-112). */
export function politicaDeUnaClave(
  keyHash: string,
  opciones: { weightBps: number; deadline?: number }
): StagePolicy {
  return politicaDeLaEtapa({}, keyHash, opciones);
}

function firmadoPor(conjunto: SignerSet, firmantes: readonly string[]): boolean {
  return conjunto.keys.filter((k) => firmantes.includes(k)).length >= conjunto.threshold;
}

/**
 * Si el operador puede mover el hilo solo (D-112: piloto con admin): arrancar y juzgar los firma él,
 * o el respaldo cuando hay plazo. Una política que no cumple esto deja el hilo trabado para siempre.
 */
export function elOperadorPuedeFirmar(policy: StagePolicy, operador: string): boolean {
  const solo = [operador];
  const respaldo = policy.deadline > 0 && firmadoPor(policy.fallback, solo);
  return (
    (firmadoPor(policy.start, solo) || respaldo) && (firmadoPor(policy.review, solo) || respaldo)
  );
}

/** Espejo de `deadline_passed`: hay plazo y el momento más temprano de la tx ya lo pasó. */
export function plazoVencido(deadline: number, masTemprano: number): boolean {
  return deadline > 0 && masTemprano > deadline;
}

/**
 * Espejo de `authorized` de `fsm.ak`: arrancar y retomar los firma `start`, juzgar `review`, y
 * vencido el plazo alcanza `fallback`.
 */
export function firmasSuficientes(
  policy: StagePolicy,
  hacia: StageState,
  firmantes: readonly string[],
  despuesDelPlazo: boolean
): boolean {
  const principal = hacia === "InProgress" ? policy.start : policy.review;
  return (
    firmadoPor(principal, firmantes) || (despuesDelPlazo && firmadoPor(policy.fallback, firmantes))
  );
}
