-- SPEC-902 G2-1a — la wallet con que cada persona va a firmar las transacciones de su etapa (CIP-30).
--
-- `Wallet`: la clave de pago que una persona probó tener, firmando un mensaje. Hay una vigente por persona,
-- y una clave vigente es de una sola: dos cuentas con la misma inflarían un umbral M-de-N. Revocarla no
-- borra la fila: los hilos que ya la nombran no cambian. `WalletChallenge`: los mensajes que esperan firma.
--
-- **Aditiva.** Dos tablas nuevas.
CREATE TABLE `Wallet` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`keyHash` text NOT NULL,
	`address` text NOT NULL,
	`createdAt` integer NOT NULL,
	`revokedAt` integer,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `Wallet_vigente_por_persona_key` ON `Wallet` (`userId`) WHERE `revokedAt` IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `Wallet_vigente_por_clave_key` ON `Wallet` (`keyHash`) WHERE `revokedAt` IS NULL;
--> statement-breakpoint
CREATE TABLE `WalletChallenge` (
	`message` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`expiresAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `WalletChallenge_userId_idx` ON `WalletChallenge` (`userId`);
