import { createHash } from "node:crypto";
import { mensajeDelLote } from "@plataforma/shared";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { createId } from "../db/id.js";
import type { EvidenceSignatureTable } from "../db/types.js";
import { db } from "../lib/db.js";
import { entorno } from "./config.js";

/**
 * El relying party es la web: su dominio es el rpID y sus orígenes los que se aceptan. **Si la web
 * cambia de dominio, todas las passkeys registradas dejan de servir** (SPEC-901 F4).
 */
export function relyingParty(): { rpID: string; origenes: string[] } {
  const origenes = entorno().WEB_ORIGIN;
  return { rpID: new URL(origenes[0]!).hostname, origenes };
}

/** El challenge de un lote: SHA-256 del mensaje, en base64url, como lo pone el navegador. */
export function challengeDelLote(stageId: string, hashes: readonly string[]): string {
  return createHash("sha256").update(mensajeDelLote(stageId, hashes), "utf8").digest("base64url");
}

type FirmaVerificada = {
  fila: Omit<EvidenceSignatureTable, "createdAt"> & { createdAt: Date };
  passkey: { id: string; counter: number };
};

/**
 * Verifica que `firmaJSON` sea la aserción WebAuthn de una passkey vigente de `userId` sobre este
 * lote. Devuelve lo que se guarda, o `null` si no verifica por cualquier motivo: sin firma, mal
 * formada, de otra persona, revocada, otro challenge, sin verificación del usuario.
 */
export async function verificarFirmaDelLote(entrada: {
  userId: string;
  stageId: string;
  hashes: readonly string[];
  firmaJSON: unknown;
}): Promise<FirmaVerificada | null> {
  if (typeof entrada.firmaJSON !== "string") return null;
  let respuesta: AuthenticationResponseJSON;
  try {
    respuesta = JSON.parse(entrada.firmaJSON) as AuthenticationResponseJSON;
  } catch {
    return null;
  }
  if (typeof respuesta?.id !== "string") return null;

  const passkey = await db
    .selectFrom("Passkey")
    .select(["id", "credentialId", "publicKey", "counter", "transports"])
    .where("credentialId", "=", respuesta.id)
    .where("userId", "=", entrada.userId)
    .where("revokedAt", "is", null)
    .executeTakeFirst();
  if (!passkey) return null;

  const challenge = challengeDelLote(entrada.stageId, entrada.hashes);
  const { rpID, origenes } = relyingParty();
  // Al firmar y no al arrancar: son 260 módulos que el resto de la API no usa.
  const { verifyAuthenticationResponse } = await import("@simplewebauthn/server");
  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: respuesta,
      expectedChallenge: challenge,
      expectedOrigin: origenes,
      expectedRPID: rpID,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64url")),
        counter: passkey.counter
      },
      requireUserVerification: true
    });
    if (!verified) return null;
    return {
      fila: {
        id: createId(),
        passkeyId: passkey.id,
        userId: entrada.userId,
        stageId: entrada.stageId,
        challenge,
        authenticatorData: respuesta.response.authenticatorData,
        clientDataJSON: respuesta.response.clientDataJSON,
        signature: respuesta.response.signature,
        createdAt: new Date()
      },
      passkey: { id: passkey.id, counter: authenticationInfo.newCounter }
    };
  } catch {
    return null;
  }
}
