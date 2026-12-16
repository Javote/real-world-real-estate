import { globSync, readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Los archivos comparten el proceso: importar la app y armar el DOM cuesta más que correr los tests de
// uno. Los que reemplazan módulos o los recargan van aparte, cada uno en su proceso.
const AISLADOS = globSync('src/**/*.test.{ts,tsx}', { cwd: import.meta.dirname }).filter(
  (archivo) =>
    /\bvi\.(mock|doMock|resetModules)\(/.test(
      readFileSync(new URL(archivo, import.meta.url), 'utf-8')
    )
)

export const comun = {
  plugins: [react()],
  test: {
    globals: true,
    // happy-dom por defecto; jsdom en el archivo que lo pide con `@vitest-environment jsdom`.
    environment: 'happy-dom',
    setupFiles: ['./src/test/a11y.ts', './src/test/testing-library-setup.ts'],
    testTimeout: 15000
  }
}

export default defineConfig({
  test: {
    projects: [
      {
        ...comun,
        test: {
          ...comun.test,
          name: 'compartido',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: AISLADOS,
          isolate: false
        }
      },
      // Después y no a la vez: Vitest descarta un proceso compartido si en la cola sigue uno aislado.
      {
        ...comun,
        test: {
          ...comun.test,
          name: 'aislado',
          include: AISLADOS,
          sequence: { groupOrder: 1 }
        }
      }
    ],

    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/routeTree.gen.ts', 'src/main.tsx', 'src/routes/-test-mount.tsx'],
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100
      }
    }
  }
})
