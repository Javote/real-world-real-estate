// El paquete trae `register-hooks.d.ts`, que TypeScript no asocia a un `.mjs`.
declare module "import-in-the-middle/register-hooks.mjs" {
  export function register(options?: unknown): void;
}
