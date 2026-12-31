import { z } from "zod";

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

/**
 * Lo que una lectura dice de la política de una etapa (SPEC-902 G1-1): un conjunto en `null` es el
 * operador, y un plazo en `null`, ninguno. Las claves son las del datum; de quién es cada una no sale.
 */
export const politicaVisibleSchema = z.strictObject({
  start: signerSetSchema.nullable(),
  review: signerSetSchema.nullable(),
  fallback: signerSetSchema.nullable(),
  deadline: z.coerce.date().nullable()
});

export type PoliticaVisible = z.infer<typeof politicaVisibleSchema>;
