import { createHash } from "node:crypto";
import { EVIDENCE_SIGNER_ROLES, type EvidenceSignerRole, mensajeDelLote } from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { createId } from "../db/id.js";
import type { EvidenceSignatureTable } from "../db/types.js";
import { agrupar } from "../lib/arrays.js";
import { db } from "../lib/db.js";
import { sql } from "../lib/kysely.js";
import type { Ejecutor } from "./audit.js";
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
        sha256Hashes: JSON.stringify(entrada.hashes),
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

/** Los hashes de una firma anterior a la 0023: los del lote que dejaron fila, en el orden en que entraron. */
async function hashesQueQuedaron(signatureId: string): Promise<string[]> {
  const filas = await db
    .selectFrom("Evidence")
    .select("sha256Hash")
    .where("signatureId", "=", signatureId)
    .orderBy(sql`rowid`)
    .execute();
  return filas.map((f) => f.sha256Hash);
}

/**
 * La firma de una evidencia con todo lo que hace falta para volver a verificarla sin nosotros, o `null`
 * si no tiene o si ya no se puede rehacer lo que firmó: no se muestra una firma que no se sustancia.
 */
export async function firmaDeLaEvidencia(
  evidenceId: string
): Promise<typeof Esquemas.FirmaDeLaEvidencia.Type | null> {
  const firma = await db
    .selectFrom("Evidence")
    .innerJoin("EvidenceSignature", "EvidenceSignature.id", "Evidence.signatureId")
    .innerJoin("Passkey", "Passkey.id", "EvidenceSignature.passkeyId")
    .select([
      "EvidenceSignature.id as id",
      "EvidenceSignature.stageId as stageId",
      "EvidenceSignature.challenge as challenge",
      "EvidenceSignature.sha256Hashes as sha256Hashes",
      "EvidenceSignature.authenticatorData as authenticatorData",
      "EvidenceSignature.clientDataJSON as clientDataJSON",
      "EvidenceSignature.signature as signature",
      "EvidenceSignature.createdAt as createdAt",
      "Passkey.publicKey as publicKey"
    ])
    .where("Evidence.id", "=", evidenceId)
    .executeTakeFirst();
  if (!firma) return null;

  const fileHashes = firma.sha256Hashes
    ? (JSON.parse(firma.sha256Hashes) as string[])
    : await hashesQueQuedaron(firma.id);
  if (challengeDelLote(firma.stageId, fileHashes) !== firma.challenge) return null;

  return {
    stageId: firma.stageId,
    fileHashes,
    publicKey: firma.publicKey,
    authenticatorData: firma.authenticatorData,
    clientDataJSON: firma.clientDataJSON,
    signature: firma.signature,
    signedAt: new Date(firma.createdAt).toISOString()
  };
}

/** Si la aserción guardada firma `challenge` con esa clave pública, sin pasar por la base ni por el dominio. */
async function asercionVerifica(
  firma: Pick<
    EvidenceSignatureTable,
    "challenge" | "authenticatorData" | "clientDataJSON" | "signature"
  > & { publicKey: string }
): Promise<boolean> {
  const { verifySignature } = await import("@simplewebauthn/server/helpers");
  const bytes = (b64url: string) => new Uint8Array(Buffer.from(b64url, "base64url"));
  try {
    const cliente = Buffer.from(firma.clientDataJSON, "base64url");
    const { type, challenge } = JSON.parse(cliente.toString("utf8"));
    if (type !== "webauthn.get" || challenge !== firma.challenge) return false;
    return await verifySignature({
      signature: bytes(firma.signature),
      data: new Uint8Array(
        Buffer.concat([
          bytes(firma.authenticatorData),
          createHash("sha256").update(cliente).digest()
        ])
      ),
      credentialPublicKey: bytes(firma.publicKey)
    });
  } catch {
    return false;
  }
}

/**
 * Quién firmó cada evidencia de un proyecto, por id de evidencia, con su rol y sin su nombre. Entra solo si
 * la firma verifica ahora, sobre la etapa y el hash que la evidencia tiene (regla 17). Revocar la passkey
 * no la saca: lo firmado antes sigue firmado.
 */
export async function firmasQueVerifican(
  e: Ejecutor,
  projectId: string
): Promise<Map<string, { role: EvidenceSignerRole; signedAt: Date }>> {
  const filas = await e
    .selectFrom("Evidence")
    .innerJoin("EvidenceSignature", "EvidenceSignature.id", "Evidence.signatureId")
    .innerJoin("Passkey", "Passkey.id", "EvidenceSignature.passkeyId")
    .innerJoin("User", "User.id", "EvidenceSignature.userId")
    .select([
      "Evidence.id as evidenceId",
      "Evidence.stageId as etapaActual",
      "Evidence.sha256Hash as sha256Hash",
      "EvidenceSignature.id as id",
      "EvidenceSignature.stageId as stageId",
      "EvidenceSignature.challenge as challenge",
      "EvidenceSignature.sha256Hashes as sha256Hashes",
      "EvidenceSignature.authenticatorData as authenticatorData",
      "EvidenceSignature.clientDataJSON as clientDataJSON",
      "EvidenceSignature.signature as signature",
      "EvidenceSignature.createdAt as createdAt",
      "Passkey.publicKey as publicKey",
      "User.role as role"
    ])
    .where("Evidence.projectId", "=", projectId)
    .orderBy(sql`"Evidence".rowid`)
    .execute();

  const vigentes = new Map<string, { role: EvidenceSignerRole; signedAt: Date }>();
  await Promise.all(
    [...agrupar(filas, (f) => f.id).values()].map(async (lote) => {
      const firma = lote[0]!;
      const role = EVIDENCE_SIGNER_ROLES.find((r) => r === firma.role);
      const hashes = firma.sha256Hashes
        ? (JSON.parse(firma.sha256Hashes) as string[])
        : lote.map((f) => f.sha256Hash);
      if (!role || challengeDelLote(firma.stageId, hashes) !== firma.challenge) return;
      if (!(await asercionVerifica(firma))) return;
      for (const f of lote) {
        if (f.etapaActual === firma.stageId && hashes.includes(f.sha256Hash)) {
          vigentes.set(f.evidenceId, { role, signedAt: new Date(firma.createdAt) });
        }
      }
    })
  );
  return vigentes;
}
