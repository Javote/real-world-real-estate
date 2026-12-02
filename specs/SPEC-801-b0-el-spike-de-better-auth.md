# SPEC-801 — B0: el spike de Better Auth

> B0 del [`PLAN-2026-12-02`](PLAN-2026-12-02-la-semana-de-los-tres-frentes.md) §3 (carril A), y el
> ítem 7 del R0 de [`PLAN-2026-12-01-stack-nuevo`](PLAN-2026-12-01-stack-nuevo.md). Corrido el
> 2026-12-02 sobre `3223170`, contra una **copia** de `apps/api/.data/dev.db` (las cinco cuentas del
> seed local, bcrypt cost 10). Descartable, como [`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md):
> vivió en un worktree que no se mergeó, y su script está en el [anexo](#anexo--el-script) para
> rehacerlo. **Resuelve D5: los tokens de agente son el plugin `apiKey`.** El estado vive en
> [`README.md`](README.md).

## Qué se hizo

`better-auth` 1.7.29 y `@better-auth/api-key` 1.7.29 sobre la **misma instancia de Kysely que usa la
app**: el `LibsqlDialect` de `lib/libsql-dialect.ts` con el `SqliteTypeCoercionPlugin`. `User`
mapeada (`modelName: "User"`, `name → fullName`), `emailAndPassword` con `hash`/`verify` de bcrypt
cost 10 y `disableSignUp`, y los plugins `admin` (los cinco roles con `createAccessControl`), `bearer`
y `apiKey` (`pnx_`, 90 días). El script corre las seis preguntas de B0 en orden y deja la base
modificada; cada corrida parte de una copia nueva.

## Lo que salió

### 1 · Versiones

| Paquete | Versión | Nota |
|---|---|---|
| `better-auth` | **1.7.29** | cumple el piso ≥ 1.7.16 |
| `@better-auth/api-key` | **1.7.29** | **`apiKey` ya no está en `better-auth/plugins`**: es este paquete aparte, con peer `better-auth ^1.7.29` |
| `@better-auth/kysely-adapter` | 1.7.29 | dependencia de `better-auth`; pide `kysely ^0.28.17 \|\| ^0.29.0` y resuelve a **una sola copia** (0.29.5, la nuestra) |

### 2 · El adaptador de Kysely con el `LibsqlDialect` de hoy: **sí**

Con `database: { db, type: "sqlite" }` Better Auth usa la instancia tal cual, sin detectar el
dialecto. Todo lo de abajo corrió así. Dos consecuencias:

- **No abre transacciones interactivas.** Con `{ db, type }` y sin `database.transaction`, el
  adaptador no tiene `transaction` y hace cada paso suelto (el `banUser` es un `UPDATE` de `User` y
  después un `DELETE` de `Session`). Es lo que pide `SPEC-618`; **B2 no activa
  `database.transaction`**.
- **Con `type: "sqlite"` escribe las fechas como texto ISO y los booleanos como 0/1**
  (`supportsDates: false`). En sus tablas no importa. En `User`, que guarda `createdAt`/`updatedAt`
  como enteros en ms, sí: ver §3.

### 3 · `User` mapeada, sin una segunda tabla: **sí, con tres cambios en la migración y dos hooks**

`getMigrations` contra la copia pide exactamente esto (lo que B2 escribe a mano en su `.sql`):

| Qué | Columnas |
|---|---|
| **`User`, columnas nuevas** | `emailVerified integer default 0 not null`, `image text`, `banned integer default 0`, `banReason text`, `banExpires date` (las tres últimas, del plugin `admin`; `role` ya existe) |
| **Tablas nuevas** | `Session`, `Account`, `Verification`, `ApiKey` (con `modelName` en PascalCase como las nuestras), sus índices por `userId`, `identifier`, `configId`, `referenceId` y `key` |

Lo que **no** sale de `getMigrations` y hace falta igual:

1. **`User.passwordHash` se va.** Better Auth valida el esquema al arrancar y **no arranca** con una
   columna `NOT NULL` que nunca escribe (`SCHEMA_MISMATCH: Required columns Better Auth never writes
   — User.passwordHash`). La credencial pasa a `Account.password`, copiada **sin rehashear** (las
   cinco filas, idénticas byte a byte), y la columna se borra en la misma migración con `ALTER TABLE
   "User" DROP COLUMN "passwordHash"` (SQLite lo permite: no tiene índice). El chequeo se puede
   apagar (`advanced.database.validateSchema: false`), pero lo que señala es real: un `createUser` del
   admin fallaría.
2. **Las fechas de `User` siguen en enteros por hooks.** Sin nada, un `banUser` deja
   `User.updatedAt = '2026-12-02T19:02:28.848Z'` (texto) y la app lo lee como `string`, no `Date`: el
   plugin de coerción solo convierte números, y en una misma columna un `ORDER BY` pondría los enteros
   antes que el texto. Con `databaseHooks.user.create.before` y `update.before` que ponen
   `Date.now()`, `setRole` y `createUser` dejan `integer`. Las tablas de Better Auth quedan en texto
   ISO: no las lee nadie más.
3. **`isActive` sigue siendo nuestra fuente, y `banned` queda sin usar.** Son flags inversos y no se
   mapean uno al otro. Con `databaseHooks.session.create.before` que devuelve `false` si
   `!isActive`, un usuario desactivado no entra (401 `FAILED_TO_CREATE_SESSION`). **Una sesión ya
   emitida sigue viva** hasta `revokeUserSessions`: el `PATCH /users/:id` que desactiva tiene que
   llamarlo (hoy es el `isActive` revalidado por request de `leerUsuario`). `banUser` también corta
   todo (revoca las sesiones y el login da 403), pero escribe `banned` y no `isActive`, y la web y
   `SPEC-221` hablan de `isActive`.

### 4 · Un `passwordHash` bcrypt existente con `hash`/`verify` propios: **sí, las cinco**

| Cuenta | Login |
|---|---|
| `admin`, `developer`, `buyer`, `verifier`, `notary` (`@example.com`, passwords del seed) | **200**, con su `role` en `user` y el token en `set-auth-token` |
| password mal | 401 |
| usuario inexistente | 401, **y paga el bcrypt igual** (`password.hash` antes del rechazo): el tiempo no lo delata, como nuestro `HASH_DUMMY` |

### 5 · El plugin `admin` con los cinco roles: **sí**

Los roles reales son `admin`, `developer`, `buyer`, `verifier`, `notary` (`shared/src/auth.ts`). El
plan R5 decía `investor` y `certifier`, que no existen en el código: corregido en el mismo commit.
`admin` lleva los permisos de `adminAc` (`set-phone` incluido, solo él); el resto, ninguno de
`user`/`session`. Con una sentencia propia `agente: ["lectura", "escritura"]`:

- `userHasPermission`: developer `agente:escritura` → `true`, buyer → `false`.
- `listUsers`: developer → `FORBIDDEN`, admin → 5.

**La membresía por proyecto no entra en Better Auth**: es política nuestra (`autorizar`, D-088) y
sigue en `CurrentUser`, como dice R5.

### 6 · `bearer`: **sí, con `requireSignature: true`**

`signInEmail` devuelve en `set-auth-token` un token de 77 caracteres: el `Session.token` (32) + `.` +
su firma HMAC con el secreto. `getSession` con `Authorization: Bearer <eso>` devuelve usuario y rol;
la sesión vence a los 7 días, como el JWT de hoy.

**`Session.token` queda en claro en la base**, y **sin `requireSignature` el `bearer` acepta ese
valor solo, sin la firma**: con una copia de la base alcanza para entrar como cualquiera con sesión
viva. Con `bearer({ requireSignature: true })`, el token sin firma se rechaza y el firmado entra.
Hoy un JWT no se puede sacar de la base; para no perder eso, **B2 va con `requireSignature: true`**.

### 7 · `apiKey` contra D5: **cumple los cuatro**

| D5 pide | Lo que hace | Medido |
|---|---|---|
| **Hasheado** | SHA-256 de la clave entera, en base64url, sin sal (la clave es de 64 letras al azar: ~365 bits) | en disco `Nt-wQiH7d4…`, distinto de la clave |
| **Con prefijo** | `defaultPrefix: "pnx_"`; guarda `prefix` y `start` (los 6 primeros: `pnx_` + 2) | `pnx_KRYR…`, 68 caracteres |
| **Vencimiento** | `keyExpiration: { defaultExpiresIn: 90 días, maxExpiresIn: 90 }` | vence a los 90 días; pedir 91 → `EXPIRES_IN_IS_TOO_LARGE` |
| **Permisos por clave** | `permissions` (JSON), verificados con el mismo control de acceso | `{"agente":["lectura"]}`: verificar `lectura` → `true`, `escritura` → `false` |

También: dueño en `referenceId` (el `userId`), revocar es `enabled = false` (`KEY_DISABLED`), y la
última vez que se usó, `lastRequest`. Cubre el `AgentToken` de `SPEC-701` R5 campo por campo.

**Lo que trae y P4 tiene que configurar o asumir:**

1. **Un rate limit de 10 pedidos por día, encendido por defecto, por clave.** El 11º verify con éxito
   devuelve `RATE_LIMITED` con `tryAgainIn` de 24 h. Un agente lo agota en un minuto. P4 lo apaga
   (`rateLimit: { enabled: false }`); el limitador por usuario es de P3.
2. **Una clave vencida se borra**: al verificarla (`KEY_EXPIRED` y la fila desaparece) y en cada alta
   y verificación, que barren todas las vencidas (cada 10 s como mucho). El `tokenId` que P4 pone en
   el `AuditLog` queda apuntando a nada: **el audit lleva también el `name` de la clave**, y la
   pregunta "qué token hizo esto" se responde desde el audit, no desde `ApiKey`. Una revocada
   (`enabled = false`) no se borra.
3. **Cada verificación escribe la fila** (`lastRequest`, `requestCount`): un viaje más a Turso por
   pedido de agente. `deferUpdates: true` lo saca del camino; P4 decide.
4. **Un permiso que falta es 401 `KEY_NOT_FOUND`, no 403.** P4 verifica sin `permissions`, lee las de
   la clave y decide el 403 en `sesionDesde`, como el resto de la autorización.
5. **La lee de `x-api-key` por defecto**, y `enableSessionForAPIKeys` (apagado) es lo que la
   convertiría en sesión. `sesionDesde` reconoce `Authorization: Bearer pnx_…` por el prefijo y llama
   a `verifyApiKey`: no hace falta ninguno de los dos.

## D5 resuelta

**Los tokens de agente son el plugin `apiKey`** (`@better-auth/api-key` 1.7.29), como D-108 decidió
si B0 lo confirmaba. La tabla `AgentToken` de `SPEC-701` R5 no se hace; su tabla es `ApiKey`, y va en
**la misma migración que B2** (plan §2 punto 3).

## Lo que B2 y P4 llevan de acá

| Qué | Por qué |
|---|---|
| `database: { db, type: "sqlite" }` con el `db` de `lib/db.ts`; **sin** `database.transaction` | §2: misma conexión, sin transacciones interactivas (`SPEC-618`) |
| La migración: las 5 columnas de `User`, las 4 tablas con sus índices, la copia de `passwordHash` a `Account` (`providerId = 'credential'`, `accountId = userId`) y `DROP COLUMN "passwordHash"` | §3. Sin el `DROP`, Better Auth no arranca |
| `databaseHooks.user.{create,update}.before` → fechas en ms | §3, punto 2 |
| `databaseHooks.session.create.before` → `false` si `!isActive`; desactivar llama a `revokeUserSessions` | §3, punto 3 |
| `bearer({ requireSignature: true })` | §6 |
| `apiKey({ defaultPrefix: "pnx_", requireName: true, keyExpiration: { defaultExpiresIn: 90 d, maxExpiresIn: 90 }, rateLimit: { enabled: false } })` | §7 |
| El `name` de la clave en el `metadataJson` del audit, junto al `tokenId` | §7, punto 2 |
| `test/esquema-contra-tipos.test.ts`: las columnas nuevas de `User` (y que `passwordHash` ya no está) a `db/types.ts`; `emailVerified` y `banned` al `SqliteTypeCoercionPlugin` | trampas de `apps/api/CLAUDE.md` |

**No medido acá, y es de B2:** el rate limit del login de Better Auth con `trustedProxyHeaders` y
`TRUST_PROXY_HOPS=1` (D-045); contra Turso remoto (el SQL es el mismo, el dialecto también); y la
forma de la respuesta de `POST /auth/login` de M2-D5 delegando en `signInEmail` (hoy da `{ token,
user }`, y el `LOGIN` del audit lo sigue escribiendo nuestra ruta: Better Auth no lo hace).

## B2: lo que cambió al implementarlo, y cómo sale

B2 tomó la tabla de arriba entera. Lo que el spike no midió o salió distinto (las obligaciones, en
D-109):

| Qué | Lo que quedó | Por qué |
|---|---|---|
| `getSession` | **una** consulta, con `advanced.database.joins: true` | sin eso son dos en serie (`Session`, después `User`), medido con `medirViajes` |
| El costo por pedido | **+1 viaje en serie** en las rutas cuya regla consulta la base (`GET /projects/:id`: 2 → 3) | la regla necesita saber quién pide, y eso ahora está en la base; con el JWT venía en el token. `viajes-por-request.test.ts` lo fija |
| `autorizar` | sin la regla "anticipada" ni la segunda pasada | `sesionDesde` ya trae el usuario de la base: token y usuario son lo mismo |
| El rate limit del login | el de D-045, sin cambios | el de Better Auth vive en su handler, que no se monta |
| El handler HTTP | **no se monta** | todo pasa por `/auth/login` y `/users`, que validan con el contrato y escriben el audit |
| La credencial | `guardarCredencial` (`platform/credencial.ts`), id `acc_<userId>`, índice único por usuario | un solo escritor; sembrar de nuevo pisa la password en vez de duplicarla |
| Desactivar | revoca las sesiones en el mismo `enLote` que el `UPDATE`, y `sesionDesde` igual rechaza `isActive` falso | §3 punto 3 |
| La migración sin secreto | `migrar()` llama a `requireBetterAuthSecret` antes de conectar | el `startCommand` migra y después arranca: sin el secreto, la versión anterior quedaba sobre una base sin `passwordHash` |
| `Session.ipAddress`/`userAgent` | quedan vacíos | no se le pasan los headers de la request: nada que guardar |

**Cómo sale (una vez, y con el dueño):**

1. Backup de las dos bases del día (`stack.md` §8b).
2. `BETTER_AUTH_SECRET` cargada en `propnexus-api` y `propnexus-api-mainnet` **antes del push** (el
   sync del Blueprint la genera, pero puede llegar después que el autodeploy). Sin ella, `migrate`
   corta antes de tocar la base y Render deja viva la versión anterior.
3. Push; CI; el deploy de cada API hasta `live` con el commit.
4. Las cinco cuentas de cada red entran con su password de siempre. Toda sesión abierta de la web se
   cerró: los JWT ya no valen.
5. `JWT_SECRET` se borra de los dos servicios después, no en la misma sesión (`CLAUDE.md`).

## Anexo — el script

`apps/api/scripts/spike-b0-better-auth.ts`, con `better-auth@1.7.29` y `@better-auth/api-key@1.7.29`
en `apps/api`. Uso: `cp apps/api/.data/dev.db /tmp/copia.db && pnpm --filter @plataforma/api exec tsx
scripts/spike-b0-better-auth.ts /tmp/copia.db`. Necesita una base con el seed local (`db:seed`).

```ts
// B0 — spike de better-auth 1.7.29 sobre una COPIA de la base. Descartable: no se mergea.
// Uso: tsx scripts/spike-b0-better-auth.ts <ruta-a-la-copia.db>
import { apiKey } from "@better-auth/api-key";
import bcrypt from "bcrypt";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { admin, bearer } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";
import { SqliteTypeCoercionPlugin } from "../src/db/sqlite-type-plugin.js";
import { Kysely, sql } from "../src/lib/kysely.js";
import { LibsqlDialect } from "../src/lib/libsql-dialect.js";

const ruta = process.argv[2];
if (!ruta) throw new Error("falta la ruta de la copia");

const dialecto = new LibsqlDialect({ url: `file:${ruta}` });
// La misma instancia que usa la app: con el plugin que convierte enteros en Date al leer.
const db = new Kysely<any>({ dialect: dialecto, plugins: [new SqliteTypeCoercionPlugin()] });

const ac = createAccessControl({ ...defaultStatements, agente: ["lectura", "escritura"] } as const);
const roles = {
  admin: ac.newRole({ ...adminAc.statements }),
  developer: ac.newRole({ agente: ["lectura", "escritura"] }),
  buyer: ac.newRole({ agente: ["lectura"] }),
  verifier: ac.newRole({}),
  notary: ac.newRole({})
};

const PASSWORDS: Record<string, string> = {
  "admin@example.com": "admin123",
  "developer@example.com": "developer123",
  "buyer@example.com": "buyer123",
  "verifier@example.com": "verifier123",
  "notary@example.com": "notary123"
};

let compares = 0;
const opciones = {
  database: { db, type: "sqlite" as const },
  secret: "spike-b0-secreto-de-prueba-de-32-bytes-minimo",
  baseURL: "http://localhost:3000",
  basePath: "/api/v1/ba",
  telemetry: { enabled: false },
  user: {
    modelName: "User",
    fields: { name: "fullName" }
  },
  session: { modelName: "Session" },
  account: { modelName: "Account" },
  verification: { modelName: "Verification" },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    password: {
      hash: (password: string) => bcrypt.hash(password, 10),
      verify: ({ hash, password }: { hash: string; password: string }) => {
        compares++;
        return bcrypt.compare(password, hash);
      }
    }
  },
  rateLimit: { enabled: false },
  plugins: [
    admin({ ac, roles, defaultRole: "buyer", adminRoles: ["admin"] }),
    bearer(),
    apiKey({
      defaultPrefix: "pnx_",
      requireName: true,
      keyExpiration: { defaultExpiresIn: 90 * 86400, maxExpiresIn: 90 },
      enableMetadata: false,
      schema: { apikey: { modelName: "ApiKey" } }
    })
  ]
};

function titulo(t: string) {
  console.log(`\n=== ${t} ===`);
}

// 1 · La migración que pediría Better Auth sobre nuestra base (sin correrla todavía).
titulo("1 · getMigrations sobre la copia");
const { toBeCreated, toBeAdded, compileMigrations, runMigrations } = await getMigrations(
  opciones as never
);
console.log(
  "tablas nuevas:",
  toBeCreated.map((t) => t.table)
);
console.log(
  "columnas nuevas:",
  toBeAdded.map((t) => `${t.table}: ${Object.keys(t.fields).join(", ")}`)
);
console.log((await compileMigrations()).trim());
await runMigrations();

// 2 · Copiar las credenciales sin rehashear.
titulo("2 · credenciales copiadas a Account");
await sql`
  INSERT INTO "Account" ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
  SELECT 'acc_' || "id", "id", 'credential', "id", "passwordHash",
         strftime('%Y-%m-%dT%H:%M:%fZ', "createdAt" / 1000.0, 'unixepoch'),
         strftime('%Y-%m-%dT%H:%M:%fZ', "updatedAt" / 1000.0, 'unixepoch')
  FROM "User"
`.execute(db);
console.log(
  (await sql<{ n: number; iguales: number }>`
    SELECT count(*) AS n, sum(a."password" = u."passwordHash") AS iguales
    FROM "Account" a JOIN "User" u ON u."id" = a."userId"`.execute(db)).rows[0]
);
// Con `passwordHash NOT NULL`, el chequeo de esquema de Better Auth no arranca: la credencial vive
// solo en Account.
await sql`ALTER TABLE "User" DROP COLUMN "passwordHash"`.execute(db);
console.log("User.passwordHash borrada");

const auth = betterAuth(opciones);

// 3 · Las cinco cuentas entran con su password de siempre.
titulo("3 · login de las cinco cuentas");
const tokens: Record<string, string> = {};
for (const [email, password] of Object.entries(PASSWORDS)) {
  const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  const header = res.headers.get("set-auth-token");
  const cuerpo = (await res.json()) as { user?: { role?: string }; token?: string };
  tokens[email] = header ?? "";
  console.log(
    email,
    res.status,
    "rol:",
    cuerpo.user?.role,
    "set-auth-token:",
    header ? `${header.slice(0, 8)}… (${header.length})` : null
  );
}
const malo = await auth.api.signInEmail({
  body: { email: "admin@example.com", password: "otra-cosa" },
  asResponse: true
});
console.log("password mal:", malo.status);
const inexistente = await auth.api.signInEmail({
  body: { email: "nadie@example.com", password: "otra-cosa" },
  asResponse: true
});
console.log("usuario inexistente:", inexistente.status, "bcrypt.compare llamados:", compares);

// 4 · bearer: la sesión por header.
titulo("4 · bearer");
for (const email of ["developer@example.com", "admin@example.com"]) {
  const s = await auth.api.getSession({
    headers: new Headers({ authorization: `Bearer ${tokens[email]}` })
  });
  console.log(email, "→", s?.user.email, s?.user.role, "sesión vence:", s?.session.expiresAt);
}
const sinFirma = tokens["developer@example.com"]!.split(".")[0];
const s2 = await auth.api.getSession({
  headers: new Headers({ authorization: `Bearer ${sinFirma}` })
});
console.log("token sin firma (solo el id de sesión):", s2 ? "ACEPTADO" : "rechazado");
const s3 = await auth.api.getSession({
  headers: new Headers({ authorization: "Bearer cualquiera.cosa" })
});
console.log("token inventado:", s3 ? "ACEPTADO" : "rechazado");

// 5 · Tipos que deja en nuestras tablas.
titulo("5 · tipos en disco");
console.log(
  (
    await sql`SELECT typeof("createdAt") c, typeof("expiresAt") e, "expiresAt" FROM "Session" LIMIT 1`.execute(
      db
    )
  ).rows
);

// 6 · admin: roles, permisos y lo que escribe en User.
titulo("6 · admin");
const dev = await db
  .selectFrom("User")
  .select(["id"])
  .where("email", "=", "developer@example.com")
  .executeTakeFirstOrThrow();
const buyer = await db
  .selectFrom("User")
  .select(["id"])
  .where("email", "=", "buyer@example.com")
  .executeTakeFirstOrThrow();
for (const [quien, id] of [
  ["developer", dev.id],
  ["buyer", buyer.id]
] as const) {
  const r = await auth.api.userHasPermission({
    body: { userId: id, permissions: { agente: ["escritura"] } }
  });
  console.log(quien, "¿agente:escritura?", r.success);
}
const adminHeaders = new Headers({ authorization: `Bearer ${tokens["admin@example.com"]}` });
const devHeaders = new Headers({ authorization: `Bearer ${tokens["developer@example.com"]}` });
const intentoDev = await auth.api
  .listUsers({ headers: devHeaders, query: {} })
  .then(() => "PERMITIDO")
  .catch((e: { status?: string }) => e.status);
console.log("developer lista usuarios:", intentoDev);
const lista = await auth.api.listUsers({ headers: adminHeaders, query: {} });
console.log("admin lista usuarios:", lista.total);

await auth.api.banUser({ headers: adminHeaders, body: { userId: buyer.id } });
const tras = await auth.api.getSession({
  headers: new Headers({ authorization: `Bearer ${tokens["buyer@example.com"]}` })
});
console.log("buyer baneado → su sesión:", tras ? "SIGUE" : "revocada");
const reLogin = await auth.api.signInEmail({
  body: { email: "buyer@example.com", password: "buyer123" },
  asResponse: true
});
console.log("buyer baneado → login:", reLogin.status);
const filaBuyer = (
  await sql`SELECT typeof("updatedAt") t, "updatedAt", "banned", "isActive" FROM "User" WHERE "id" = ${buyer.id}`.execute(
    db
  )
).rows[0];
console.log("User del buyer después del ban:", filaBuyer);
const leido = await db
  .selectFrom("User")
  .select(["updatedAt", "createdAt"])
  .where("id", "=", buyer.id)
  .executeTakeFirstOrThrow();
console.log(
  "leído por la app: updatedAt es Date?",
  leido.updatedAt instanceof Date,
  "createdAt es Date?",
  leido.createdAt instanceof Date
);

// 7 · apiKey contra D5.
titulo("7 · apiKey");
const creada = await auth.api.createApiKey({
  body: { userId: dev.id, name: "claude-code", permissions: { agente: ["lectura"] } }
});
console.log("clave:", `${creada.key.slice(0, 8)}… (${creada.key.length})`, "vence:", creada.expiresAt);
const fila = (
  await sql<Record<string, unknown>>`SELECT * FROM "ApiKey" WHERE "id" = ${creada.id}`.execute(db)
).rows[0]!;
console.log("en disco:", {
  key: `${String(fila.key).slice(0, 10)}…`,
  enClaro: fila.key === creada.key,
  prefix: fila.prefix,
  start: fila.start,
  referenceId: fila.referenceId === dev.id,
  permissions: fila.permissions,
  rateLimitEnabled: fila.rateLimitEnabled,
  rateLimitMax: fila.rateLimitMax,
  rateLimitTimeWindow: fila.rateLimitTimeWindow,
  expiresAt: fila.expiresAt
});
const larga = await auth.api
  .createApiKey({ body: { userId: dev.id, name: "larga", expiresIn: 91 * 86400 } })
  .then(() => "ACEPTADA")
  .catch((e: { body?: { code?: string } }) => e.body?.code);
console.log("vencimiento de 91 días:", larga);

const verificar = (permissions?: Record<string, string[]>) =>
  auth.api.verifyApiKey({ body: { key: creada.key, ...(permissions ? { permissions } : {}) } });
console.log("verify lectura:", (await verificar({ agente: ["lectura"] })).valid);
console.log("verify escritura:", (await verificar({ agente: ["escritura"] })).valid);
const tras2 = (
  await sql<Record<string, unknown>>`SELECT "lastRequest", "requestCount" FROM "ApiKey" WHERE "id" = ${creada.id}`.execute(
    db
  )
).rows[0];
console.log("después de 2 verify:", tras2);

let n = 2;
let primerRechazo: string | null = null;
while (n < 15 && !primerRechazo) {
  const r = await verificar();
  n++;
  if (!r.valid) primerRechazo = `${n}º verify: ${r.error?.code}`;
}
console.log("rate limit por defecto:", primerRechazo ?? "ninguno en 15");

await auth.api.updateApiKey({ body: { keyId: creada.id, userId: dev.id, enabled: false } });
console.log("revocada (enabled=false):", (await verificar()).valid);

const otra = await auth.api.createApiKey({
  body: { userId: dev.id, name: "por-vencer", rateLimitEnabled: false }
});
await sql`UPDATE "ApiKey" SET "expiresAt" = ${new Date(Date.now() - 1000).toISOString()} WHERE "id" = ${otra.id}`.execute(
  db
);
const r = await auth.api.verifyApiKey({ body: { key: otra.key } });
const sigue = (await sql`SELECT count(*) n FROM "ApiKey" WHERE "id" = ${otra.id}`.execute(db))
  .rows[0];
console.log("vencida → verify:", r.valid, r.error?.code, "¿la fila sigue?", sigue);

const sesionDeClave = await auth.api.getSession({
  headers: new Headers({ "x-api-key": creada.key })
});
console.log("getSession con x-api-key (enableSessionForAPIKeys=false):", sesionDeClave ? "sí" : "no");

// 8 · Lo que B2 tendría que poner: fechas de User en enteros, isActive como fuente, firma obligatoria.
titulo("8 · hooks + requireSignature");
const ahora = () => Date.now() as unknown as Date;
const auth2 = betterAuth({
  ...opciones,
  plugins: [
    admin({ ac, roles, defaultRole: "buyer", adminRoles: ["admin"] }),
    bearer({ requireSignature: true }),
    opciones.plugins[2]!
  ],
  databaseHooks: {
    user: {
      create: { before: async (u) => ({ data: { ...u, createdAt: ahora(), updatedAt: ahora() } }) },
      update: { before: async (u) => ({ data: { ...u, updatedAt: ahora() } }) }
    },
    session: {
      create: {
        before: async (s) => {
          const u = await db
            .selectFrom("User")
            .select(["isActive"])
            .where("id", "=", s.userId)
            .executeTakeFirst();
          if (!u?.isActive) return false;
        }
      }
    }
  }
});
const login2 = await auth2.api.signInEmail({
  body: { email: "developer@example.com", password: "developer123" },
  asResponse: true
});
const firmado = login2.headers.get("set-auth-token")!;
const ok = await auth2.api.getSession({
  headers: new Headers({ authorization: `Bearer ${firmado}` })
});
const crudo = await auth2.api.getSession({
  headers: new Headers({ authorization: `Bearer ${firmado.split(".")[0]}` })
});
console.log("firmado:", ok ? "aceptado" : "RECHAZADO", "· sin firma:", crudo ? "ACEPTADO" : "rechazado");

const adminH2 = new Headers({
  authorization: `Bearer ${(await auth2.api.signInEmail({ body: { email: "admin@example.com", password: "admin123" }, asResponse: true })).headers.get("set-auth-token")}`
});
await auth2.api.setRole({ headers: adminH2, body: { userId: dev.id, role: "developer" } });
console.log(
  "setRole → User.updatedAt:",
  (await sql`SELECT typeof("updatedAt") t FROM "User" WHERE "id" = ${dev.id}`.execute(db)).rows[0]
);
const nuevo = await auth2.api.createUser({
  headers: adminH2,
  body: { email: "nuevo@example.com", password: "nuevo-123", name: "Nuevo", role: "notary" }
});
console.log(
  "createUser →",
  (
    await sql`SELECT typeof("createdAt") c, typeof("updatedAt") u, "role", "isActive" FROM "User" WHERE "id" = ${nuevo.user.id}`.execute(
      db
    )
  ).rows[0],
  (
    await sql`SELECT substr("password", 1, 7) p FROM "Account" WHERE "userId" = ${nuevo.user.id}`.execute(
      db
    )
  ).rows[0]
);

await sql`UPDATE "User" SET "isActive" = 0 WHERE "id" = ${dev.id}`.execute(db);
const inactivo = await auth2.api.signInEmail({
  body: { email: "developer@example.com", password: "developer123" },
  asResponse: true
});
console.log("isActive=0 → login:", inactivo.status, await inactivo.text());
const sesionVieja = await auth2.api.getSession({
  headers: new Headers({ authorization: `Bearer ${firmado}` })
});
console.log("isActive=0 → sesión ya emitida:", sesionVieja ? "SIGUE" : "revocada");
await auth2.api.revokeUserSessions({ headers: adminH2, body: { userId: dev.id } });
const tras3 = await auth2.api.getSession({
  headers: new Headers({ authorization: `Bearer ${firmado}` })
});
console.log("después de revokeUserSessions:", tras3 ? "SIGUE" : "revocada");

const tokenAdmin = adminH2.get("authorization")!.slice("Bearer ".length);
console.log(
  "Session.token en disco == token sin firma:",
  (
    await sql`SELECT count(*) n FROM "Session" WHERE "token" = ${tokenAdmin.split(".")[0]}`.execute(
      db
    )
  ).rows[0]
);

await db.destroy();
```

### La corrida del 2026-12-02

Los `WARN`/`ERROR` son el log de Better Auth en los rechazos esperados.

```text

=== 1 · getMigrations sobre la copia ===
tablas nuevas: [ 'Session', 'Account', 'Verification', 'ApiKey' ]
columnas nuevas: [ 'User: emailVerified, image, banned, banReason, banExpires' ]
alter table "User" add column "emailVerified" integer default 0 not null;

alter table "User" add column "image" text;

alter table "User" add column "banned" integer default 0;

alter table "User" add column "banReason" text;

alter table "User" add column "banExpires" date;

create table "Session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "User" ("id") on delete cascade, "impersonatedBy" text);

create table "Account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "User" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

create table "Verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

create table "ApiKey" ("id" text not null primary key, "configId" text not null, "name" text, "start" text, "referenceId" text not null, "prefix" text, "key" text not null, "refillInterval" integer, "refillAmount" integer, "lastRefillAt" date, "enabled" integer, "rateLimitEnabled" integer, "rateLimitTimeWindow" integer, "rateLimitMax" integer, "requestCount" integer, "remaining" integer, "lastRequest" date, "expiresAt" date, "createdAt" date not null, "updatedAt" date not null, "permissions" text, "metadata" text);

create index "Session_userId_idx" on "Session" ("userId");

create index "Account_userId_idx" on "Account" ("userId");

create index "Verification_identifier_idx" on "Verification" ("identifier");

create index "ApiKey_configId_idx" on "ApiKey" ("configId");

create index "ApiKey_referenceId_idx" on "ApiKey" ("referenceId");

create index "ApiKey_key_idx" on "ApiKey" ("key");

=== 2 · credenciales copiadas a Account ===
{ n: 5, iguales: 5 }
User.passwordHash borrada

=== 3 · login de las cinco cuentas ===
admin@example.com 200 rol: admin set-auth-token: xWE67z9g… (77)
developer@example.com 200 rol: developer set-auth-token: xVS6FNDg… (77)
buyer@example.com 200 rol: buyer set-auth-token: qSdNjRWM… (77)
verifier@example.com 200 rol: verifier set-auth-token: 2GKsU0n0… (77)
notary@example.com 200 rol: notary set-auth-token: RSNFQEus… (77)
2026-12-02T19:04:05.233Z WARN [Better Auth]: Invalid password
password mal: 401
2026-12-02T19:04:05.327Z WARN [Better Auth]: User not found
usuario inexistente: 401 bcrypt.compare llamados: 6

=== 4 · bearer ===
developer@example.com → developer@example.com developer sesión vence: 2026-12-09T19:04:04.461Z
admin@example.com → admin@example.com admin sesión vence: 2026-12-09T19:04:04.344Z
token sin firma (solo el id de sesión): ACEPTADO
token inventado: rechazado

=== 5 · tipos en disco ===
[ { c: 'text', e: 'text', expiresAt: '2026-12-09T19:04:04.344Z' } ]

=== 6 · admin ===
developer ¿agente:escritura? true
buyer ¿agente:escritura? false
developer lista usuarios: FORBIDDEN
admin lista usuarios: 5
buyer baneado → su sesión: revocada
buyer baneado → login: 403
User del buyer después del ban: {
  t: 'text',
  updatedAt: '2026-12-02T19:04:05.373Z',
  banned: 1,
  isActive: true
}
leído por la app: updatedAt es Date? false createdAt es Date? true

=== 7 · apiKey ===
clave: pnx_mTPN… (68) vence: 2027-03-02T19:04:05.499Z
en disco: {
  key: 'rzrMZtyv5P…',
  enClaro: false,
  prefix: 'pnx_',
  start: 'pnx_mT',
  referenceId: true,
  permissions: '{"agente":["lectura"]}',
  rateLimitEnabled: 1,
  rateLimitMax: 10,
  rateLimitTimeWindow: 86400000,
  expiresAt: '2027-03-02T19:04:05.499Z'
}
vencimiento de 91 días: EXPIRES_IN_IS_TOO_LARGE
verify lectura: true
2026-12-02T19:04:05.519Z ERROR [Better Auth]: Failed to validate API key: [APIError: API Key not found] {
  status: 'UNAUTHORIZED',
  body: { message: 'API Key not found', code: 'KEY_NOT_FOUND' },
  headers: {},
  statusCode: 401
}
verify escritura: false
después de 2 verify: { lastRequest: '2026-12-02T19:04:05.513Z', requestCount: 1 }
2026-12-02T19:04:05.570Z ERROR [Better Auth]: Failed to validate API key: [APIError: Rate limit exceeded.] {
  status: 'TOO_MANY_REQUESTS',
  body: {
    message: 'Rate limit exceeded.',
    code: 'RATE_LIMITED',
    details: { tryAgainIn: 86399995 }
  },
  headers: {},
  statusCode: 429
}
rate limit por defecto: 12º verify: RATE_LIMITED
2026-12-02T19:04:05.576Z ERROR [Better Auth]: Failed to validate API key: [APIError: API Key is disabled] {
  status: 'UNAUTHORIZED',
  body: { message: 'API Key is disabled', code: 'KEY_DISABLED' },
  headers: {},
  statusCode: 401
}
revocada (enabled=false): false
2026-12-02T19:04:05.584Z ERROR [Better Auth]: Failed to validate API key: [APIError: API Key has expired] {
  status: 'UNAUTHORIZED',
  body: { message: 'API Key has expired', code: 'KEY_EXPIRED' },
  headers: {},
  statusCode: 401
}
vencida → verify: false KEY_EXPIRED ¿la fila sigue? { n: 0 }
getSession con x-api-key (enableSessionForAPIKeys=false): no

=== 8 · hooks + requireSignature ===
firmado: aceptado · sin firma: rechazado
setRole → User.updatedAt: { t: 'integer' }
createUser → { c: 'integer', u: 'integer', role: 'notary', isActive: true } { p: '$2b$10$' }
2026-12-02T19:04:06.018Z ERROR [Better Auth]: Failed to create session
isActive=0 → login: 401 {"message":"Failed to create session","code":"FAILED_TO_CREATE_SESSION"}
isActive=0 → sesión ya emitida: SIGUE
después de revokeUserSessions: revocada
Session.token en disco == token sin firma: { n: 1 }
```
