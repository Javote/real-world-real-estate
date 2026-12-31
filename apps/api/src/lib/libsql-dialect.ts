import {
  LibsqlConnection,
  LibsqlDialect as LibsqlDialectBase,
  LibsqlDriver
} from "@libsql/kysely-libsql";
import { type CompiledQuery, type QueryResult, SqliteAdapter } from "./kysely.js";

// Con `false`, Kysely pone un mutex global y cada consulta del proceso espera a la anterior. Contra
// libSQL no protege nada: cada conexión es independiente y cada transacción abre su propio stream.
class LibsqlAdapter extends SqliteAdapter {
  override get supportsMultipleConnections() {
    return true;
  }
}

type Cliente = LibsqlDriver["client"];
type EnEspera = {
  consulta: CompiledQuery;
  entregar: (resultado: QueryResult<unknown> | Promise<QueryResult<unknown>>) => void;
};

const sentencia = ({ sql, parameters }: CompiledQuery) => ({ sql, args: parameters as never });

/**
 * Las lecturas que salen juntas (un `Promise.all`, o dos pedidos a la vez) van en un solo viaje. Sobre
 * HTTP cada consulta es un `fetch`, y es lo que más CPU gasta en un pedido.
 */
class LecturasJuntas {
  #enEspera: EnEspera[] = [];

  constructor(
    private readonly cliente: Cliente,
    private readonly unaSola: (consulta: CompiledQuery) => Promise<QueryResult<unknown>>
  ) {}

  leer(consulta: CompiledQuery): Promise<QueryResult<unknown>> {
    return new Promise((entregar) => {
      // `nextTick` corre cuando no quedan promesas por resolver: ahí ya llegaron las del mismo grupo.
      if (this.#enEspera.length === 0) process.nextTick(() => this.#enviar());
      this.#enEspera.push({ consulta, entregar });
    });
  }

  async #enviar() {
    const grupo = this.#enEspera;
    this.#enEspera = [];
    const porSeparado = () => {
      for (const { consulta, entregar } of grupo) entregar(this.unaSola(consulta));
    };
    if (grupo.length === 1) return porSeparado();

    try {
      const resultados = await this.cliente.batch(
        grupo.map(({ consulta }) => sentencia(consulta)),
        "read"
      );
      for (const [i, { entregar }] of grupo.entries()) entregar({ rows: resultados[i]!.rows });
    } catch {
      // El lote falla entero: sueltas, cada una recibe su resultado o su propio error.
      porSeparado();
    }
  }
}

class Conexion extends LibsqlConnection {
  #enTransaccion = false;

  constructor(
    cliente: Cliente,
    private readonly lecturas: LecturasJuntas
  ) {
    super(cliente);
  }

  override async executeQuery<R>(consulta: CompiledQuery): Promise<QueryResult<R>> {
    if (this.#enTransaccion || consulta.query.kind !== "SelectQueryNode") {
      return super.executeQuery(consulta);
    }
    return (await this.lecturas.leer(consulta)) as QueryResult<R>;
  }

  override async beginTransaction() {
    await super.beginTransaction();
    this.#enTransaccion = true;
  }
}

class Driver extends LibsqlDriver {
  readonly #lecturas = new LecturasJuntas(this.client, (consulta) =>
    new LibsqlConnection(this.client).executeQuery(consulta)
  );

  override async acquireConnection() {
    return new Conexion(this.client, this.#lecturas);
  }
}

export class LibsqlDialect extends LibsqlDialectBase {
  #driver?: LibsqlDriver;

  override createAdapter() {
    return new LibsqlAdapter();
  }

  override createDriver() {
    const { client } = super.createDriver() as LibsqlDriver;
    this.#driver = new Driver(client, true);
    return this.#driver;
  }

  // El cliente del driver que Kysely crea en su constructor: misma conexión y misma versión de
  // `@libsql/client` que las consultas, y `db.destroy()` lo sigue cerrando.
  get cliente(): Cliente {
    return this.#driver!.client;
  }
}
