import type { Server } from "node:http";
import app from "./app.js";
import { initAnchorPort } from "./lib/anchor.js";
import { db } from "./lib/db.js";
import { avisosDelEntorno, entorno } from "./platform/config.js";

// Una variable mal formada se ve acá y no en la primera request que la usa; ninguna frena el arranque.
const port = entorno().PORT;
for (const aviso of avisosDelEntorno()) console.warn(`[arranque] ${aviso}`);

console.log("[arranque] migraciones listas, levantando la API");

const server: Server = app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});

// Los 5 min de Node cortan un lote de 4 PDF de 200 MB con un uplink de 2 MB/s.
server.requestTimeout = 30 * 60_000;

// Después de escuchar: Render mata el deploy si el puerto no abre, y el anclaje no frena el resto.
initAnchorPort()
  .then((puerto) => {
    console.log(`AnchorPort listo en modo "${puerto.mode}"`);

    if ("walletAddress" in puerto) {
      console.log(`Wallet de servicio: ${(puerto as { walletAddress: string }).walletAddress}`);
    }

    // Lo que el adaptador descubrió al arrancar: cada hilo referencia el de su versión (D-083, D-112).
    if ("referenceScriptOutputRef" in puerto) {
      const conScripts = puerto as unknown as {
        referenceScriptOutputRef(version: "v1" | "v2"): string | null;
      };
      const de = (version: "v1" | "v2") =>
        conScripts.referenceScriptOutputRef(version) ?? "sin publicar";
      console.log(`Reference scripts: v1 ${de("v1")} · v2 ${de("v2")}`);
    }
  })
  .catch((error) => {
    console.error("[arranque] el AnchorPort no pudo inicializarse", error);
  });

function cerrar(senal: NodeJS.Signals) {
  console.log(`[${senal}] cerrando: no se aceptan requests nuevas`);

  const forzar = setTimeout(() => {
    console.error("[cierre] no terminó a tiempo, saliendo a la fuerza");
    process.exit(1);
  }, 10_000);
  forzar.unref();

  const cerrarBase = async () => {
    try {
      await db.destroy();
    } catch (error) {
      console.error("[cierre] fallo al cerrar la base", error);
    }
    console.log("[cierre] listo");
    process.exit(0);
  };

  server.close(cerrarBase);
}

process.on("SIGTERM", () => cerrar("SIGTERM"));
process.on("SIGINT", () => cerrar("SIGINT"));
