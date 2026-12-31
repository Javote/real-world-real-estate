import { type RequestListener, Server } from "node:http";
import supertest from "supertest/index.js";
import { escuchar } from "./escuchar.js";

// `import request from "supertest"` llega acá (alias de `vitest.config.mts`). Supertest abre un puerto
// por pedido con `listen(0)` (ver `escuchar`); acá cada app usa uno solo mientras viva el proceso.
// Supertest lo necesita ya abierto, y abrirlo es asíncrono: por eso hay algunos de reserva.
const enReserva = await Promise.all(Array.from({ length: 4 }, nuevo));
const servidores = new WeakMap<RequestListener, Server>();

async function nuevo(): Promise<Server> {
  const servidor = (await escuchar()).unref();
  servidor.keepAliveTimeout = 0;
  return servidor;
}

function servidorDe(app: RequestListener): Server {
  let servidor = servidores.get(app);
  if (!servidor) {
    servidor = enReserva.pop();
    if (!servidor) throw new Error("Cinco apps nuevas sin un `await` en el medio: usá `escuchar`.");
    servidor.on("request", app);
    servidores.set(app, servidor);
    void nuevo().then((otro) => enReserva.push(otro));
  }
  return servidor;
}

export default (app: RequestListener | Server) =>
  supertest(app instanceof Server ? app : servidorDe(app));
