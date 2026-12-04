import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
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
    include: ["test/**/*.test.ts"],
    globalSetup: ["./test/global-setup.ts", "./test/global-setup-minio.mts"],
    setupFiles: ["./test/setup-db.ts"],
    env: {
      DATABASE_URL: "file:./.data/test.template.db",
      BETTER_AUTH_SECRET: "test-secret-de-better-auth-jamas-en-produccion",
      NODE_ENV: "test",
      UPLOAD_DIR: "./test-uploads",
      LOGIN_RATE_LIMIT_MAX: "100000",
      ANCHOR_DAILY_QUOTA: "100000"
    },
    fileParallelism: true,

    // línea sin cubrir vive en su propio `/* v8 ignore … -- @preserve: <motivo>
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
