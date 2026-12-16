import "dotenv/config";
import { db, enLote } from "../lib/db.js";
import { correrSiEsPuntoDeEntrada } from "../lib/punto-de-entrada.js";
import { ALCANCES_DE_AGENTE, type AlcanceDeAgente } from "../platform/agente.js";
import { audit, auditSiGano } from "../platform/audit.js";
import { auth } from "../platform/better-auth.js";
import { alcanceDe, rolPermite } from "../platform/tokens-de-agente.js";

// Los tokens de agente no tienen pantalla en v1 (SPEC-701 O26): los emite y revoca el dueño con este
// comando y entrega el token a mano. El token sale una sola vez, acá; en la base queda su hash.

const USO = `Uso:
  agente:token emitir <email> <nombre> <lectura|escritura>
  agente:token revocar <tokenId>
  agente:token listar <email>`;

// `canal` solo separa al agente del resto (0017): lo que dice que no fue la web es esta marca.
const DESDE_EL_COMANDO = { origen: "comando" } as const;

export type Emitido = { token: string; tokenId: string; expiresAt: Date };

async function usuarioActivo(email: string) {
  const usuario = await db
    .selectFrom("User")
    .select(["id", "role", "isActive"])
    .where("email", "=", email)
    .executeTakeFirst();
  if (!usuario?.isActive) throw new Error("No hay un usuario activo con ese email.");
  return usuario;
}

export async function emitir(
  email: string,
  nombre: string,
  alcance: AlcanceDeAgente
): Promise<Emitido> {
  const usuario = await usuarioActivo(email);
  if (!rolPermite(usuario.role, alcance)) {
    throw new Error(`El rol ${usuario.role} no admite tokens de ${alcance}.`);
  }

  const creada = await auth.api.createApiKey({
    body: { userId: usuario.id, name: nombre, permissions: { agente: [alcance] } }
  });

  // El plugin escribe la clave por su lado y no entra en un lote con el audit: si el audit falla, la
  // clave se revoca antes de salir, y no queda un token emitido sin registro.
  try {
    await audit(db, {
      action: "ISSUE_AGENT_TOKEN",
      entityType: "User",
      entityId: usuario.id,
      metadata: {
        ...DESDE_EL_COMANDO,
        tokenId: creada.id,
        nombre,
        alcance,
        expiresAt: creada.expiresAt
      }
    }).execute();
  } catch (error) {
    await db.updateTable("ApiKey").set({ enabled: 0 }).where("id", "=", creada.id).execute();
    throw error;
  }

  return { token: creada.key, tokenId: creada.id, expiresAt: creada.expiresAt as Date };
}

/** Revocar es `enabled = false`: la fila queda, y verificarla da `KEY_DISABLED`. Dos veces es una. */
export async function revocar(tokenId: string): Promise<boolean> {
  const clave = await db
    .selectFrom("ApiKey")
    .select(["referenceId", "name"])
    .where("id", "=", tokenId)
    .executeTakeFirst();
  if (!clave) throw new Error("No hay un token con ese id.");

  const [revocada] = await enLote(
    db
      .updateTable("ApiKey")
      .set({ enabled: 0, updatedAt: new Date().toISOString() })
      .where("id", "=", tokenId)
      .where("enabled", "=", 1)
      .returning("id"),
    auditSiGano(db, {
      action: "REVOKE_AGENT_TOKEN",
      entityType: "User",
      entityId: clave.referenceId,
      metadata: { ...DESDE_EL_COMANDO, tokenId, nombre: clave.name }
    })
  );
  return revocada.length > 0;
}

export type TokenListado = {
  tokenId: string;
  nombre: string | null;
  inicio: string | null;
  alcance: AlcanceDeAgente | null;
  activo: boolean;
  vence: string | null;
  usadoPorUltimaVez: string | null;
};

/** Los tokens de un usuario, sin el hash. Uno vencido no aparece: el plugin lo borra al barrer. */
export async function listar(email: string): Promise<TokenListado[]> {
  const usuario = await db
    .selectFrom("User")
    .select("id")
    .where("email", "=", email)
    .executeTakeFirst();
  if (!usuario) throw new Error("No hay un usuario con ese email.");

  const claves = await db
    .selectFrom("ApiKey")
    .select(["id", "name", "start", "permissions", "enabled", "expiresAt", "lastRequest"])
    .where("referenceId", "=", usuario.id)
    .orderBy("createdAt")
    .execute();

  return claves.map((c) => ({
    tokenId: c.id,
    nombre: c.name,
    inicio: c.start,
    alcance: alcanceDe(c.permissions ? JSON.parse(c.permissions) : null),
    activo: Boolean(c.enabled),
    vence: c.expiresAt,
    usadoPorUltimaVez: c.lastRequest
  }));
}

const esAlcance = (x: string | undefined): x is AlcanceDeAgente =>
  ALCANCES_DE_AGENTE.some((a) => a === x);

/** El comando: devuelve lo que imprime. Nunca imprime el email ni el hash; el token, solo al emitir. */
export async function agenteToken(argv: readonly string[]): Promise<string> {
  const [accion, ...args] = argv;

  if (accion === "emitir" && args.length === 3 && esAlcance(args[2])) {
    const [email, nombre] = args as [string, string];
    const { token, tokenId, expiresAt } = await emitir(email, nombre, args[2]);
    return [
      `Token de ${args[2]} "${nombre}" (${tokenId}), vence ${expiresAt.toISOString()}.`,
      "Se muestra esta sola vez; en la base queda su hash:",
      token
    ].join("\n");
  }

  if (accion === "revocar" && args.length === 1) {
    return (await revocar(args[0] as string))
      ? `Token ${args[0]} revocado.`
      : `El token ${args[0]} ya estaba revocado.`;
  }

  if (accion === "listar" && args.length === 1) {
    const tokens = await listar(args[0] as string);
    return tokens.length === 0 ? "Sin tokens." : JSON.stringify(tokens, null, 2);
  }

  throw new Error(USO);
}

export async function main(argv: readonly string[] = process.argv.slice(2)) {
  console.log(await agenteToken(argv));
}

correrSiEsPuntoDeEntrada(import.meta.url, main, db.destroy.bind(db));
