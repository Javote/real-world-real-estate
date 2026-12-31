import { defineConfig, mergeConfig } from 'vitest/config'
import { comun } from './vitest.config'

export default mergeConfig(
  comun,
  defineConfig({
    test: {
      // axe lee estilos computados, y happy-dom devuelve `display` vacío: la capa mide en jsdom.
      environment: 'jsdom',
      setupFiles: ['./a11y/vitest-setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      exclude: ['src/test/a11y.smoke.test.tsx']
    }
  })
)
