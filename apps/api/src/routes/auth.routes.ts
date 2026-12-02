import { loginRequestSchema, loginResponseSchema, meResponseSchema } from "@plataforma/shared";
import { Router } from "express";
import type { UserRole } from "../db/types.js";
import { db } from "../lib/db.js";
import { conUsuario, delegarAOrpc, OpenAPIHandler, ORPCError, os } from "../lib/orpc.js";
import { authenticate, authorize, CUALQUIER_ROL } from "../middlewares/auth.js";
import { loginRateLimiter } from "../middlewares/rateLimit.js";
import { auth } from "../platform/better-auth.js";
import { writeAuditLog } from "../utils/audit.js";

const PREFIJO_ABSOLUTO = "/api/v1/auth";

export type AuthContext = { user?: { id: string; email: string; role: UserRole } };
const orpc = os.$context<AuthContext>();

const router = Router();

const loginProcedure = orpc
  .route({ method: "POST", path: "/login" })
  .input(loginRequestSchema)
  .output(loginResponseSchema)
  .handler(async ({ input }) => {
    // Better Auth paga el bcrypt también si el email no existe: el tiempo no lo delata. Un usuario
    // inactivo no llega a tener sesión (el hook de `session.create`) y sale igual que una password mal.
    const respuesta = await auth.api.signInEmail({
      body: { email: input.email, password: input.password, rememberMe: true },
      asResponse: true
    });

    if (respuesta.status === 401 || respuesta.status === 403) {
      throw new ORPCError("UNAUTHORIZED", { message: "Invalid credentials" });
    }
    const token = respuesta.headers.get("set-auth-token");
    if (!respuesta.ok || !token) {
      throw new Error(`signInEmail respondió ${respuesta.status}`);
    }

    const { user } = (await respuesta.json()) as {
      user: { id: string; email: string; role: UserRole; name: string };
    };

    await writeAuditLog({
      actorUserId: user.id,
      action: "LOGIN",
      entityType: "User",
      entityId: user.id
    });

    return loginResponseSchema.parse({
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.name
      }
    });
  });
const loginHandler = new OpenAPIHandler({ loginProcedure });

router.post("/login", loginRateLimiter(), delegarAOrpc(loginHandler, PREFIJO_ABSOLUTO));

const meProcedure = orpc
  .route({ method: "GET", path: "/me" })
  .output(meResponseSchema)
  .handler(async ({ context }) => {
    const user = await db
      .selectFrom("User")
      .select(["id", "email", "role", "fullName", "isActive", "createdAt"])
      .where("id", "=", context.user!.id)
      .executeTakeFirst();

    // El guard ya lo leyó, pero pudo borrarse en el medio: es una sesión que no vale, no un 500.
    if (!user) throw new ORPCError("UNAUTHORIZED", { message: "User not active" });

    return meResponseSchema.parse({
      ...user,
      createdAt: user.createdAt.toISOString()
    });
  });
const meHandler = new OpenAPIHandler({ meProcedure });

router.get(
  "/me",
  authenticate,
  authorize({ roles: CUALQUIER_ROL, acceso: { scopeEnQuery: "User.id = usuario" } }),
  delegarAOrpc(meHandler, PREFIJO_ABSOLUTO, conUsuario)
);

export const authOrpcRouter = {
  loginProcedure,
  meProcedure
};

export default router;
