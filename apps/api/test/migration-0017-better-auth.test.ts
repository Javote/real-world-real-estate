import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import bcrypt from "bcrypt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createId } from "../src/db/id.js";
import { applyPendingMigrations, MIGRATIONS_DIR } from "../src/db/migrate.js";
import { createClient } from "../src/lib/libsql-client.js";

const MIGRACION = "0017_better_auth.sql";

let client: ReturnType<typeof createClient>;
let anteriores: string;
const usuarios: { id: string; hash: string; createdAt: number; updatedAt: number }[] = [];
let auditoria: string;

beforeAll(async () => {
  anteriores = mkdtempSync(path.join(tmpdir(), "migraciones-antes-0017-"));
  for (const archivo of readdirSync(MIGRATIONS_DIR).filter(
    (a) => a.endsWith(".sql") && a < MIGRACION
  )) {
    copyFileSync(path.join(MIGRATIONS_DIR, archivo), path.join(anteriores, archivo));
  }

  client = createClient({ url: ":memory:" });
  await applyPendingMigrations(client, anteriores);

  for (const [i, role] of (["admin", "developer", "buyer"] as const).entries()) {
    const usuario = {
      id: createId(),
      hash: await bcrypt.hash(`password-${i}`, 4),
      createdAt: 1_700_000_000_000 + i,
      updatedAt: 1_700_000_100_000 + i
    };
    usuarios.push(usuario);
    await client.execute({
      sql: `INSERT INTO User (id, email, passwordHash, role, fullName, isActive, createdAt, updatedAt)
            VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      args: [
        usuario.id,
        `u${i}@test.local`,
        usuario.hash,
        role,
        `Usuario ${i}`,
        usuario.createdAt,
        usuario.updatedAt
      ]
    });
  }

  auditoria = createId();
  await client.execute({
    sql: "INSERT INTO AuditLog (id, action, entityType, entityId, createdAt) VALUES (?, 'LOGIN', 'User', ?, ?)",
    args: [auditoria, usuarios[0]?.id ?? "", Date.now()]
  });

  copyFileSync(path.join(MIGRATIONS_DIR, MIGRACION), path.join(anteriores, MIGRACION));
  expect(await applyPendingMigrations(client, anteriores)).toEqual([MIGRACION]);
});

afterAll(() => {
  client.close();
  rmSync(anteriores, { recursive: true, force: true });
});

describe("migración 0017 — Better Auth sobre la tabla User de hoy", () => {
  it("copia cada credencial a Account sin rehashear, byte a byte", async () => {
    const cuentas = (
      await client.execute(
        "SELECT id, accountId, providerId, userId, password, createdAt, updatedAt FROM Account ORDER BY createdAt"
      )
    ).rows;

    expect(cuentas.map((c) => ({ ...c }))).toEqual(
      usuarios.map((u) => ({
        id: `acc_${u.id}`,
        accountId: u.id,
        providerId: "credential",
        userId: u.id,
        password: u.hash,
        createdAt: new Date(u.createdAt).toISOString(),
        updatedAt: new Date(u.updatedAt).toISOString()
      }))
    );
  });

  it("User ya no tiene passwordHash, y sí las columnas de Better Auth con sus defaults", async () => {
    const columnas = (await client.execute("PRAGMA table_info(User)")).rows.map((c) => c.name);
    expect(columnas).not.toContain("passwordHash");
    expect(columnas).toEqual(
      expect.arrayContaining(["emailVerified", "image", "banned", "banReason", "banExpires"])
    );

    const fila = (
      await client.execute({
        sql: "SELECT emailVerified, banned, createdAt FROM User WHERE id = ?",
        args: [usuarios[0]?.id ?? ""]
      })
    ).rows[0];
    expect({ ...fila }).toEqual({
      emailVerified: 0,
      banned: 0,
      createdAt: usuarios[0]?.createdAt
    });
  });

  it("una sola credencial por usuario", async () => {
    await expect(
      client.execute({
        sql: `INSERT INTO Account (id, accountId, providerId, userId, password, createdAt, updatedAt)
              VALUES ('otra', ?, 'credential', ?, 'x', '', '')`,
        args: [usuarios[1]?.id ?? "", usuarios[1]?.id ?? ""]
      })
    ).rejects.toThrow(/UNIQUE/);
  });

  it("el audit que ya existía queda en el canal web, y no hay otro canal que web y agente", async () => {
    const fila = (
      await client.execute({ sql: "SELECT canal FROM AuditLog WHERE id = ?", args: [auditoria] })
    ).rows[0];
    expect(fila?.canal).toBe("web");

    await expect(
      client.execute({
        sql: "INSERT INTO AuditLog (id, action, entityType, entityId, createdAt, canal) VALUES (?, 'X', 'User', 'x', 0, 'mcp')",
        args: [createId()]
      })
    ).rejects.toThrow(/CHECK/);
  });

  it("crea las tablas de sesiones, verificaciones y claves de agente", async () => {
    const tablas = (
      await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
    ).rows.map((t) => t.name);
    expect(tablas).toEqual(
      expect.arrayContaining(["Session", "Account", "Verification", "ApiKey"])
    );
  });
});
