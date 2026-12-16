import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mensajeDelLote } from "@plataforma/shared";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";
import request from "supertest";
import app from "../../src/app.js";

// Un autenticador de software: lo que hace el dispositivo de una persona al crear una passkey y al
// firmar con ella, con una clave P-256 (ES256) en memoria. Los tests de la API firman con esto lo
// que la web firma con `@simplewebauthn/browser` (D-112, SPEC-901 F4).

const ORIGEN = "http://localhost:3000";
const b64 = (bytes: Uint8Array) => isoBase64URL.fromBuffer(new Uint8Array(bytes));
const sha256 = (datos: Uint8Array | string) =>
  new Uint8Array(createHash("sha256").update(datos).digest());

const UP = 0x01;
const UV = 0x04;
const AT = 0x40;

export interface Autenticador {
  credentialId: string;
  /**
   * La respuesta a las opciones de registro que devolvió la API. `atestacionFalsa` manda una
   * auto-atestación `packed` firmada sobre otros datos; `sinTransportes`, sin `transports`.
   */
  registrar(
    opciones: { challenge: string; rp?: { id?: string } },
    variantes?: { atestacionFalsa?: boolean; sinTransportes?: boolean }
  ): Record<string, unknown>;
  /** La aserción sobre un challenge, como la arma el navegador. `flags` cambia lo que declara. */
  firmar(
    challenge: string,
    opciones?: { flags?: number; origen?: string }
  ): Record<string, unknown>;
}

export function crearAutenticador(rpID = "localhost"): Autenticador {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const credId = new Uint8Array(randomBytes(16));
  const credentialId = b64(credId);
  // Como una passkey sincronizada: el contador queda en 0, y con 0 nadie lo compara (SPEC-901 F4).
  const contador = 0;

  const clienteJSON = (type: string, challenge: string, origen: string) =>
    new TextEncoder().encode(
      JSON.stringify({ type, challenge, origin: origen, crossOrigin: false })
    );

  const datosDelAutenticador = (flags: number, extra: Uint8Array = new Uint8Array()) => {
    const cuenta = new Uint8Array(4);
    new DataView(cuenta.buffer).setUint32(0, contador);
    return new Uint8Array([...sha256(rpID), flags, ...cuenta, ...extra]);
  };

  return {
    credentialId,
    registrar(opciones, { atestacionFalsa = false, sinTransportes = false } = {}) {
      const cose = isoCBOR.encode(
        new Map<number, number | Uint8Array>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, isoBase64URL.toBuffer(jwk.x!)],
          [-3, isoBase64URL.toBuffer(jwk.y!)]
        ])
      );
      const largo = new Uint8Array([credId.length >> 8, credId.length & 0xff]);
      const authData = datosDelAutenticador(
        UP | UV | AT,
        new Uint8Array([...new Uint8Array(16), ...largo, ...credId, ...cose])
      );
      const attStmt = atestacionFalsa
        ? new Map<string, unknown>([
            ["alg", -7],
            ["sig", new Uint8Array(sign("sha256", Buffer.from("otra cosa"), privateKey))]
          ])
        : new Map();
      const attestationObject = isoCBOR.encode(
        new Map<string, unknown>([
          ["fmt", atestacionFalsa ? "packed" : "none"],
          ["attStmt", attStmt],
          ["authData", authData]
        ]) as never
      );
      return {
        id: credentialId,
        rawId: credentialId,
        type: "public-key",
        response: {
          clientDataJSON: b64(clienteJSON("webauthn.create", opciones.challenge, ORIGEN)),
          attestationObject: b64(attestationObject),
          ...(sinTransportes ? {} : { transports: ["internal"] })
        },
        clientExtensionResults: {},
        authenticatorAttachment: "platform"
      };
    },
    firmar(challenge, { flags = UP | UV, origen = ORIGEN } = {}) {
      const authData = datosDelAutenticador(flags);
      const clientDataJSON = clienteJSON("webauthn.get", challenge, origen);
      const firma = sign(
        "sha256",
        Buffer.from([...authData, ...sha256(clientDataJSON)]),
        privateKey
      );
      return {
        id: credentialId,
        rawId: credentialId,
        type: "public-key",
        response: {
          clientDataJSON: b64(clientDataJSON),
          authenticatorData: b64(authData),
          signature: b64(new Uint8Array(firma))
        },
        clientExtensionResults: {},
        authenticatorAttachment: "platform"
      };
    }
  };
}

/** Registra una passkey nueva para quien tiene `token`, por la API, y devuelve su autenticador. */
export async function conPasskey(token: string): Promise<Autenticador> {
  const autenticador = crearAutenticador();
  const opciones = await request(app)
    .post("/api/v1/passkeys/registration-options")
    .set("Authorization", `Bearer ${token}`);
  if (opciones.status !== 200) {
    throw new Error(
      `Sin opciones de registro: ${opciones.status} ${JSON.stringify(opciones.body)}`
    );
  }
  const alta = await request(app)
    .post("/api/v1/passkeys")
    .set("Authorization", `Bearer ${token}`)
    .send(autenticador.registrar(opciones.body));
  if (alta.status !== 201) {
    throw new Error(`No se pudo registrar la passkey: ${alta.status} ${JSON.stringify(alta.body)}`);
  }
  return autenticador;
}

/** El challenge de un lote, armado de los bytes de cada archivo, como lo arma la web. */
export function challengeDe(stageId: string, archivos: readonly (Buffer | string)[]): string {
  const hashes = archivos.map((a) => createHash("sha256").update(a).digest("hex"));
  return b64(sha256(mensajeDelLote(stageId, hashes)));
}

/** El valor del campo `signature` del multipart para subir `archivos` a `stageId`. */
export function firmaDelLote(
  autenticador: Autenticador,
  stageId: string,
  archivos: readonly (Buffer | string)[]
): string {
  return JSON.stringify(autenticador.firmar(challengeDe(stageId, archivos)));
}

const porToken = new Map<string, Promise<Autenticador>>();

/**
 * La firma de un lote de quien tiene `token`, con una passkey que se registra la primera vez que ese
 * token sube algo. Es lo que manda la web en el campo `signature`.
 */
export async function firmaPara(
  token: string,
  stageId: string,
  archivos: readonly (Buffer | string)[]
): Promise<string> {
  let autenticador = porToken.get(token);
  if (!autenticador) {
    autenticador = conPasskey(token);
    porToken.set(token, autenticador);
  }
  return firmaDelLote(await autenticador, stageId, archivos);
}
