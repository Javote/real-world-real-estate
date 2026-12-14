import { apiKey } from "@better-auth/api-key";
import bcrypt from "bcrypt";
import { betterAuth } from "better-auth";
import { admin, bearer } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";
import { createId } from "../db/id.js";
import type { UserRole } from "../db/types.js";
import { db } from "../lib/db.js";
import { PREFIJO_DE_TOKEN } from "./agente.js";
import { requireBetterAuthSecret } from "./config.js";
import { BCRYPT_COST } from "./credencial.js";

const ac = createAccessControl({ ...defaultStatements, agente: ["lectura", "escritura"] } as const);

// Solo el rol: la membresía por proyecto es política nuestra (`autorizar`, D-088).
export const roles = {
  admin: ac.newRole({ ...adminAc.statements }),
  developer: ac.newRole({ agente: ["lectura", "escritura"] }),
  buyer: ac.newRole({ agente: ["lectura"] }),
  verifier: ac.newRole({}),
  notary: ac.newRole({})
} satisfies Record<UserRole, unknown>;

// `User` guarda sus fechas en ms; Better Auth, con `type: "sqlite"`, las escribiría como texto ISO.
const ahoraEnMs = () => Date.now() as unknown as Date;

// No se monta su handler HTTP: lo que se usa pasa por nuestras rutas (`/auth/login`, `/users`), que
// validan con el contrato y escriben el `AuditLog`. Sin transacciones interactivas (SPEC-618): con
// `{ db, type }` y sin `database.transaction`, cada paso va suelto.
export const auth = betterAuth({
  database: { db: db as never, type: "sqlite" },
  secret: requireBetterAuthSecret(),
  telemetry: { enabled: false },
  // Cinco spans por request para una lectura que ya se ve en `authenticate` y en el pedido a la base.
  experimental: { instrumentation: { enabled: false } },
  logger: { level: "error" },
  user: {
    modelName: "User",
    fields: { name: "fullName" },
    additionalFields: { isActive: { type: "boolean", input: false, returned: true } }
  },
  session: { modelName: "Session", expiresIn: 7 * 24 * 60 * 60, disableSessionRefresh: true },
  account: { modelName: "Account" },
  verification: { modelName: "Verification" },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    password: {
      hash: (password) => bcrypt.hash(password, BCRYPT_COST),
      verify: ({ hash, password }) => bcrypt.compare(password, hash)
    }
  },
  // `joins`: la sesión y su usuario en una sola consulta, no dos en serie (SPEC-610).
  advanced: { database: { generateId: () => createId(), joins: true } },
  databaseHooks: {
    user: {
      create: {
        before: async (u) => ({ data: { ...u, createdAt: ahoraEnMs(), updatedAt: ahoraEnMs() } })
      },
      update: { before: async (u) => ({ data: { ...u, updatedAt: ahoraEnMs() } }) }
    },
    session: {
      create: {
        before: async (s) => {
          const usuario = await db
            .selectFrom("User")
            .select("isActive")
            .where("id", "=", s.userId)
            .executeTakeFirst();
          if (!usuario?.isActive) return false;
        }
      }
    }
  },
  plugins: [
    admin({ ac, roles, defaultRole: "buyer", adminRoles: ["admin"] }),
    bearer({ requireSignature: true }),
    // Los tokens de agente (SPEC-701 R5, SPEC-801 §7). Sin su rate limit de 10 por día: un agente lo
    // agota en un minuto. Una clave vencida la borra el plugin; el audit guarda su nombre.
    apiKey({
      defaultPrefix: PREFIJO_DE_TOKEN,
      requireName: true,
      keyExpiration: { defaultExpiresIn: 90 * 24 * 60 * 60, maxExpiresIn: 90 },
      rateLimit: { enabled: false },
      schema: { apikey: { modelName: "ApiKey" } }
    })
  ]
});
