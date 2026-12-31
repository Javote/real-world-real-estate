import { once } from "node:events";
import { createServer, type RequestListener, type Server } from "node:http";

/**
 * Un servidor en un puerto libre de `127.0.0.1`. Con `listen(0)` a secas, macOS puede dar un puerto que
 * otro programa ya usa en `127.0.0.1`, y los pedidos le llegan a él: un 401 o un 404 al azar.
 */
export async function escuchar(app?: RequestListener): Promise<Server> {
  const servidor = createServer(app).listen(0, "127.0.0.1");
  await once(servidor, "listening");
  return servidor;
}
