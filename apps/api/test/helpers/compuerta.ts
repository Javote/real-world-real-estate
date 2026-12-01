import { db } from "../../src/lib/db.js";

type Metodo = "selectFrom" | "insertInto" | "updateTable";

/**
 * Frena la consulta número `saltear + 1` que arme `db.<metodo>(tabla)` hasta que el test la suelte:
 * `antes` la frena antes de ejecutarla y `despues` con el resultado ya leído. Sirve para forzar el
 * intercalado de dos pedidos concurrentes, que `Promise.all` no garantiza (AUDITORIA-2026-12-01 §2).
 * Una consulta que viaja en un `enLote` no pasa por acá: el lote se compila, no se ejecuta.
 */
export function compuerta(
  metodo: Metodo,
  tabla: string,
  cuando: "antes" | "despues" = "antes",
  saltear = 0
) {
  let soltar!: () => void;
  let avisar!: () => void;
  const abierta = new Promise<void>((r) => {
    soltar = r;
  });
  const llego = new Promise<void>((r) => {
    avisar = r;
  });
  const instancia = db as unknown as Record<Metodo, (t: string) => object>;
  const original = instancia[metodo];
  let restantes = saltear;
  let armada = true;

  const envolver = (consulta: object): object =>
    new Proxy(consulta, {
      get(blanco, clave, receptor) {
        const valor = Reflect.get(blanco, clave, receptor);
        if (typeof valor !== "function") return valor;
        if (typeof clave === "string" && clave.startsWith("execute")) {
          return async (...args: unknown[]) => {
            if (cuando === "antes") {
              avisar();
              await abierta;
              return valor.apply(blanco, args);
            }
            const resultado = await valor.apply(blanco, args);
            avisar();
            await abierta;
            return resultado;
          };
        }
        return (...args: unknown[]) => {
          const siguiente = valor.apply(blanco, args);
          return typeof siguiente === "object" && siguiente !== null && "execute" in siguiente
            ? envolver(siguiente)
            : siguiente;
        };
      }
    });

  instancia[metodo] = (t: string) => {
    const consulta = original.call(db, t);
    if (!armada || t !== tabla) return consulta;
    if (restantes > 0) {
      restantes--;
      return consulta;
    }
    armada = false;
    return envolver(consulta);
  };

  return {
    llego,
    soltar() {
      Reflect.deleteProperty(instancia, metodo);
      soltar();
    }
  };
}
