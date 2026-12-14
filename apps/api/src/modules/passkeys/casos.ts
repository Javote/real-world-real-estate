import type { Esquemas } from "@plataforma/shared/http-api";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { DateTime, Effect } from "effect";
import { createId } from "../../db/id.js";
import { Audit } from "../../platform/servicios/audit.js";
import { Db } from "../../platform/servicios/db.js";
import { ERRORES, type ErrorDeApi } from "../../platform/servicios/errores.js";
import { relyingParty } from "../../platform/webauthn.js";

type Passkey = typeof Esquemas.Passkey.Type;
type OpcionesDeRegistro = typeof Esquemas.OpcionesDeRegistro.Type;

/** Cuánto vive el challenge de un registro: lo que tarda una persona en tocar el sensor. */
export const VIDA_DEL_CHALLENGE_MS = 5 * 60 * 1000;

// Al registrar y no al arrancar: son 260 módulos que el resto de la API no usa.
const webauthn = Effect.promise(() => import("@simplewebauthn/server"));

const transportesDe = (json: string | null): string[] =>
  json ? (JSON.parse(json) as string[]) : [];

/** Las passkeys vigentes de quien pide: la web las ofrece al firmar. */
export const listar = Effect.fnUntraced(function* (
  userId: string
): Effect.fn.Return<Passkey[], never, Db> {
  const db = yield* Db;
  const filas = yield* db.consulta((k) =>
    k
      .selectFrom("Passkey")
      .select(["id", "credentialId", "transports", "createdAt", "lastUsedAt"])
      .where("userId", "=", userId)
      .where("revokedAt", "is", null)
      .orderBy("createdAt", "asc")
      .execute()
  );
  return filas.map((f) => ({
    id: f.id,
    credentialId: f.credentialId,
    transports: transportesDe(f.transports),
    createdAt: f.createdAt,
    lastUsedAt: f.lastUsedAt === null ? null : new Date(f.lastUsedAt)
  }));
});

/**
 * Las opciones para que el navegador cree una passkey, con un challenge que se guarda y que el
 * registro consume. Un usuario puede tener varios vivos: dos dispositivos registrando a la vez. Sin attestation: no nos importa de qué marca es el dispositivo,
 * sino que la clave sea de esta persona y pida verificarla.
 */
export const opcionesDeRegistro = Effect.fnUntraced(function* (usuario: {
  id: string;
}): Effect.fn.Return<OpcionesDeRegistro, never, Db> {
  const db = yield* Db;
  const { email, fullName } = yield* db.consulta((k) =>
    k
      .selectFrom("User")
      .select(["email", "fullName"])
      .where("id", "=", usuario.id)
      .executeTakeFirstOrThrow()
  );
  const vigentes = yield* listar(usuario.id);
  const { rpID } = relyingParty();
  const { generateRegistrationOptions } = yield* webauthn;
  const opciones = yield* Effect.promise(() =>
    generateRegistrationOptions({
      rpName: "PropNexus",
      rpID,
      userName: email,
      userDisplayName: fullName,
      userID: new TextEncoder().encode(usuario.id),
      attestationType: "none",
      excludeCredentials: vigentes.map((p) => ({ id: p.credentialId })),
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" }
    })
  );
  const ahora = (yield* DateTime.nowAsDate).getTime();
  yield* db.enLote(
    db.kysely
      .deleteFrom("PasskeyChallenge")
      .where("userId", "=", usuario.id)
      .where("expiresAt", "<=", ahora),
    db.kysely.insertInto("PasskeyChallenge").values({
      challenge: opciones.challenge,
      userId: usuario.id,
      expiresAt: ahora + VIDA_DEL_CHALLENGE_MS
    })
  );
  return opciones as unknown as OpcionesDeRegistro;
});

/** El challenge que firmó el navegador, del `clientDataJSON` de la respuesta. */
const challengeDeLaRespuesta = (respuesta: unknown) =>
  Effect.try({
    try: () => {
      const { clientDataJSON } = (respuesta as { response: { clientDataJSON: string } }).response;
      return String(
        JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8")).challenge
      );
    },
    catch: () => new ERRORES.PASSKEY_REGISTRATION_FAILED()
  });

/**
 * Verifica la passkey nueva contra un challenge vivo de quien la registra y la guarda, con su audit.
 * El challenge se consume en el mismo lote: no sirve dos veces.
 */
export const registrar = Effect.fnUntraced(function* (entrada: {
  userId: string;
  respuesta: unknown;
}): Effect.fn.Return<Passkey, ErrorDeApi<"PASSKEY_REGISTRATION_FAILED">, Db | Audit> {
  const db = yield* Db;
  const audit = yield* Audit;
  const ahora = yield* DateTime.nowAsDate;
  const firmado = yield* challengeDeLaRespuesta(entrada.respuesta);
  const guardado = yield* db.consulta((k) =>
    k
      .selectFrom("PasskeyChallenge")
      .select(["challenge"])
      .where("challenge", "=", firmado)
      .where("userId", "=", entrada.userId)
      .where("expiresAt", ">", ahora.getTime())
      .executeTakeFirst()
  );
  if (!guardado) return yield* new ERRORES.PASSKEY_REGISTRATION_FAILED();

  const { rpID, origenes } = relyingParty();
  const { verifyRegistrationResponse } = yield* webauthn;
  const info = yield* Effect.tryPromise({
    try: () =>
      verifyRegistrationResponse({
        response: entrada.respuesta as RegistrationResponseJSON,
        expectedChallenge: guardado.challenge,
        expectedOrigin: origenes,
        expectedRPID: rpID,
        requireUserVerification: true
      }),
    catch: () => new ERRORES.PASSKEY_REGISTRATION_FAILED()
  });
  if (!info.verified) return yield* new ERRORES.PASSKEY_REGISTRATION_FAILED();

  const { credential } = info.registrationInfo;
  const id = createId();
  yield* db.enLote(
    db.kysely.deleteFrom("PasskeyChallenge").where("challenge", "=", guardado.challenge),
    db.kysely.insertInto("Passkey").values({
      id,
      userId: entrada.userId,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: credential.transports ? JSON.stringify(credential.transports) : null,
      createdAt: ahora
    }),
    audit.fila({
      actorUserId: entrada.userId,
      action: "REGISTER_PASSKEY",
      entityType: "User",
      entityId: entrada.userId,
      metadata: { passkeyId: id }
    })
  );
  return {
    id,
    credentialId: credential.id,
    transports: credential.transports ?? [],
    createdAt: ahora,
    lastUsedAt: null
  };
});

/**
 * Revoca una passkey propia: no firma más, pero la fila queda, porque su clave pública es la que
 * re-verifica lo que firmó antes.
 */
export const revocar = Effect.fnUntraced(function* (entrada: {
  userId: string;
  id: string;
}): Effect.fn.Return<void, ErrorDeApi<"NOT_FOUND">, Db | Audit> {
  const db = yield* Db;
  const audit = yield* Audit;
  const ahora = yield* DateTime.nowAsDate;
  const [revocadas] = yield* db.enLote(
    db.kysely
      .updateTable("Passkey")
      .set({ revokedAt: ahora.getTime() })
      .where("id", "=", entrada.id)
      .where("userId", "=", entrada.userId)
      .where("revokedAt", "is", null)
      .returning("id"),
    audit.siGano({
      actorUserId: entrada.userId,
      action: "REVOKE_PASSKEY",
      entityType: "User",
      entityId: entrada.userId,
      metadata: { passkeyId: entrada.id }
    })
  );
  if (revocadas.length === 0) return yield* new ERRORES.NOT_FOUND();
});
