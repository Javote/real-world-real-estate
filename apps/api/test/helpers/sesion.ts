import request from "supertest";
import app from "../../src/app.js";
import { createId } from "../../src/db/id.js";
import type { UserRole } from "../../src/db/types.js";
import { db } from "../../src/lib/db.js";
import { guardarCredencial, hashearPassword } from "../../src/platform/credencial.js";

const PASSWORD = "password-de-la-sesion-de-prueba";

/** Un usuario nuevo con su credencial, y una sesión real: la que da `POST /auth/login`. */
export async function usuarioConSesion(
  role: UserRole,
  prefijo = "sesion"
): Promise<{ id: string; email: string; token: string }> {
  const id = createId();
  const email = `${prefijo}-${id}@example.com`;
  const ahora = new Date();
  await db
    .insertInto("User")
    .values({
      id,
      email,
      fullName: `Usuario ${prefijo}`,
      role,
      isActive: true,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  await guardarCredencial(db, id, await hashearPassword(PASSWORD), ahora).execute();

  const res = await request(app).post("/api/v1/auth/login").send({ email, password: PASSWORD });
  return { id, email, token: res.body.token as string };
}
