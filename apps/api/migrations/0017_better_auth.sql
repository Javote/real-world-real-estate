-- B2 (PLAN-2026-12-02 §3, D-108): Better Auth detrás de `sesionDesde`, sobre la tabla `User` de hoy.
-- El DDL es el que pidió `getMigrations` en el spike (SPEC-801 §3 y su corrida), con `modelName` en
-- PascalCase como el resto de las tablas. Las tablas de Better Auth guardan las fechas como texto ISO
-- (`type: "sqlite"`, `supportsDates: false`); `User` las sigue guardando en ms, por los hooks de
-- `platform/better-auth.ts`.
--
-- **La credencial se muda a `Account`, sin rehashear** (bcrypt cost 10, D-046): una fila
-- `providerId = 'credential'` por usuario, con `accountId = userId`, y `User.passwordHash` se borra en
-- el mismo lote. Sin el `DROP`, Better Auth no arranca (`SCHEMA_MISMATCH`: una columna `NOT NULL` que
-- nunca escribe). El runner aplica el archivo como un solo `batch`: la copia y el `DROP` entran juntos
-- o no entra ninguno.
--
-- **`ApiKey` y `AuditLog.canal` van acá y los usa P4** (plan §2 punto 3: una migración, un backup).
-- `canal` nace `web` en toda fila existente: hasta P4 no hay otro.
--
-- **No es idempotente por diseño**: el runner la registra en `_migrations` en el mismo lote, y un
-- `DROP COLUMN` no tiene `IF EXISTS`. Corre una vez por base, con el backup del día (`stack.md` §8b).

ALTER TABLE `User` ADD COLUMN `emailVerified` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `User` ADD COLUMN `image` text;
--> statement-breakpoint
ALTER TABLE `User` ADD COLUMN `banned` integer DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `User` ADD COLUMN `banReason` text;
--> statement-breakpoint
ALTER TABLE `User` ADD COLUMN `banExpires` date;
--> statement-breakpoint
CREATE TABLE `Session` (
	`id` text PRIMARY KEY NOT NULL,
	`expiresAt` date NOT NULL,
	`token` text NOT NULL UNIQUE,
	`createdAt` date NOT NULL,
	`updatedAt` date NOT NULL,
	`ipAddress` text,
	`userAgent` text,
	`userId` text NOT NULL REFERENCES `User` (`id`) ON DELETE CASCADE,
	`impersonatedBy` text
);
--> statement-breakpoint
CREATE TABLE `Account` (
	`id` text PRIMARY KEY NOT NULL,
	`accountId` text NOT NULL,
	`providerId` text NOT NULL,
	`userId` text NOT NULL REFERENCES `User` (`id`) ON DELETE CASCADE,
	`accessToken` text,
	`refreshToken` text,
	`idToken` text,
	`accessTokenExpiresAt` date,
	`refreshTokenExpiresAt` date,
	`scope` text,
	`password` text,
	`createdAt` date NOT NULL,
	`updatedAt` date NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expiresAt` date NOT NULL,
	`createdAt` date NOT NULL,
	`updatedAt` date NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ApiKey` (
	`id` text PRIMARY KEY NOT NULL,
	`configId` text NOT NULL,
	`name` text,
	`start` text,
	`referenceId` text NOT NULL,
	`prefix` text,
	`key` text NOT NULL,
	`refillInterval` integer,
	`refillAmount` integer,
	`lastRefillAt` date,
	`enabled` integer,
	`rateLimitEnabled` integer,
	`rateLimitTimeWindow` integer,
	`rateLimitMax` integer,
	`requestCount` integer,
	`remaining` integer,
	`lastRequest` date,
	`expiresAt` date,
	`createdAt` date NOT NULL,
	`updatedAt` date NOT NULL,
	`permissions` text,
	`metadata` text
);
--> statement-breakpoint
CREATE INDEX `Session_userId_idx` ON `Session` (`userId`);
--> statement-breakpoint
CREATE INDEX `Account_userId_idx` ON `Account` (`userId`);
--> statement-breakpoint
CREATE UNIQUE INDEX `Account_credential_key` ON `Account` (`userId`) WHERE `providerId` = 'credential';
--> statement-breakpoint
CREATE INDEX `Verification_identifier_idx` ON `Verification` (`identifier`);
--> statement-breakpoint
CREATE INDEX `ApiKey_configId_idx` ON `ApiKey` (`configId`);
--> statement-breakpoint
CREATE INDEX `ApiKey_referenceId_idx` ON `ApiKey` (`referenceId`);
--> statement-breakpoint
CREATE INDEX `ApiKey_key_idx` ON `ApiKey` (`key`);
--> statement-breakpoint
INSERT INTO `Account` (`id`, `accountId`, `providerId`, `userId`, `password`, `createdAt`, `updatedAt`)
SELECT 'acc_' || `id`, `id`, 'credential', `id`, `passwordHash`,
       strftime('%Y-%m-%dT%H:%M:%fZ', `createdAt` / 1000.0, 'unixepoch'),
       strftime('%Y-%m-%dT%H:%M:%fZ', `updatedAt` / 1000.0, 'unixepoch')
FROM `User`;
--> statement-breakpoint
ALTER TABLE `User` DROP COLUMN `passwordHash`;
--> statement-breakpoint
ALTER TABLE `AuditLog` ADD COLUMN `canal` text DEFAULT 'web' NOT NULL CHECK (`canal` IN ('web', 'agente'));
