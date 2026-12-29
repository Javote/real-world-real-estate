import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Importar la app cuesta más que correr los tests de un archivo: los archivos comparten el proceso, con
// la base y el entorno restaurados antes de cada uno (`test/setup-db.ts`). Los que reemplazan módulos o
// los recargan van aparte, cada uno en su proceso.
const TESTS = readdirSync(path.join(import.meta.dirname, "test"))
  .filter((archivo) => archivo.endsWith(".test.ts"))
  .map((archivo) => `test/${archivo}`);
const AISLADOS = TESTS.filter((archivo) =>
  /\bvi\.(mock|doMock|resetModules)\(/.test(
    readFileSync(path.join(import.meta.dirname, archivo), "utf-8")
  )
);

const comun = {
  resolve: {
    alias: {
      // El identidad va primero: un alias de string también toma sus subrutas, y el helper importa esta.
      "supertest/index.js": "supertest/index.js",
      supertest: path.resolve(import.meta.dirname, "test/helpers/supertest.ts"),
      // Antes que el índice: un alias de string también toma `@plataforma/shared/<subruta>`.
      "@plataforma/shared/contract": path.resolve(
        import.meta.dirname,
        "../../packages/shared/src/contract/index.ts"
      ),
      "@plataforma/shared/http-api": path.resolve(
        import.meta.dirname,
        "../../packages/shared/src/http-api/index.ts"
      ),
      "@plataforma/shared": path.resolve(import.meta.dirname, "../../packages/shared/src/index.ts"),
      "@plataforma/cardano": path.resolve(
        import.meta.dirname,
        "../../packages/cardano/src/index.ts"
      )
    }
  },
  test: {
    setupFiles: ["./test/setup-db.ts"],
    // El tope corta un test colgado, no uno lento: con la máquina cargada, los de 5 s por defecto
    // vencían en tests que solos tardan menos de uno.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      DATABASE_URL: "file:./.data/test.template.db",
      BETTER_AUTH_SECRET: "test-secret-de-better-auth-jamas-en-produccion",
      NODE_ENV: "test",
      // El origen con que firma `test/helpers/passkey.ts`; el `.env` de un carril trae otro puerto.
      WEB_ORIGIN: "http://localhost:3000",
      UPLOAD_DIR: "./test-uploads",
      LOGIN_RATE_LIMIT_MAX: "100000",
      ANCHOR_DAILY_QUOTA: "100000"
    }
  }
};

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts", "./test/global-setup-minio.mts"],
    projects: [
      {
        ...comun,
        test: {
          ...comun.test,
          name: "compartido",
          include: ["test/**/*.test.ts"],
          exclude: AISLADOS,
          isolate: false
        }
      },
      // Después y no a la vez: Vitest descarta un proceso compartido si en la cola sigue uno aislado.
      {
        ...comun,
        test: {
          ...comun.test,
          name: "aislado",
          include: AISLADOS,
          sequence: { groupOrder: 1 }
        }
      }
    ],

    coverage: {
      provider: "v8",
      reporter: ["text-summary", "html"],
      include: ["src/**/*.ts"],
      exclude: ["src/server.ts", "src/db/types.ts"],
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100
      }
    }
  }
});
