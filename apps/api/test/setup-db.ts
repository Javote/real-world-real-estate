import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { beforeAll, vi } from "vitest";
import { SQLITE_SIDECARS, TEMPLATE_DB, TEST_DB_DIR } from "./global-setup.js";

// Corre antes de cada archivo, también cuando el proceso ya corrió otros: cada uno arranca con la base
// de la plantilla, sin uploads y con el entorno del principio.
const BASE = path.join(TEST_DB_DIR, `${process.pid}.db`);
const UPLOADS = path.join(process.cwd(), "test-uploads", String(process.pid));

const proceso = globalThis as {
  entornoInicial?: NodeJS.ProcessEnv;
  soltarLaBase?: () => Promise<void>;
};

vi.useRealTimers();
vi.restoreAllMocks();
vi.unstubAllGlobals();

proceso.entornoInicial ??= {
  ...process.env,
  DATABASE_URL: `file:./${BASE}`,
  UPLOAD_DIR: UPLOADS
};
for (const clave of Object.keys(process.env)) {
  if (!(clave in proceso.entornoInicial)) delete process.env[clave];
}
Object.assign(process.env, proceso.entornoInicial);

await proceso.soltarLaBase?.();
for (const sufijo of SQLITE_SIDECARS) rmSync(`${BASE}${sufijo}`, { force: true });
copyFileSync(TEMPLATE_DB, BASE);
rmSync(UPLOADS, { recursive: true, force: true });
mkdirSync(UPLOADS, { recursive: true });

beforeAll(async () => {
  const { db } = await import("../src/lib/db.js");
  // La conexión es del proceso: el `db.destroy()` de un archivo no puede dejar sin base al siguiente.
  db.destroy = async () => {};
  // Al abrir una transacción, el cliente de libSQL se queda sin conexión y abre otra: la del archivo
  // nuevo. Con `rollback`, que no espera a las lecturas que hayan quedado a medias.
  proceso.soltarLaBase = async () => {
    const transaccion = await db.startTransaction().execute();
    await transaccion.rollback().execute();
  };

  const { initAnchorPort } = await import("../src/lib/anchor.js");
  await initAnchorPort();
});
