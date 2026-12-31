-- D-112, SPEC-901 F4 — la evidencia la firma quien la sube, con una passkey.
--
-- `Passkey`: las credenciales WebAuthn de cada usuario (varias por usuario). La
-- clave pública queda aunque se revoque: es la que re-verifica las firmas
-- viejas. `PasskeyChallenge`: los challenges de registro vivos, varios por
-- usuario (dos dispositivos pueden estar registrando a la vez).
-- `EvidenceSignature`: la aserción de un lote, completa, para que cualquiera la
-- vuelva a verificar sin nosotros; cada `Evidence` del lote la apunta.
--
-- **Aditiva.** Tablas nuevas y una columna nula: la evidencia de antes queda
-- sin firma, y así se muestra.
CREATE TABLE `Passkey` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`credentialId` text NOT NULL,
	`publicKey` text NOT NULL,
	`counter` integer DEFAULT 0 NOT NULL,
	`transports` text,
	`createdAt` integer NOT NULL,
	`lastUsedAt` integer,
	`revokedAt` integer,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `Passkey_credentialId_key` ON `Passkey` (`credentialId`);
--> statement-breakpoint
CREATE INDEX `Passkey_userId_idx` ON `Passkey` (`userId`);
--> statement-breakpoint
CREATE TABLE `PasskeyChallenge` (
	`challenge` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`expiresAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `PasskeyChallenge_userId_idx` ON `PasskeyChallenge` (`userId`);
--> statement-breakpoint
CREATE TABLE `EvidenceSignature` (
	`id` text PRIMARY KEY NOT NULL,
	`passkeyId` text NOT NULL,
	`userId` text NOT NULL,
	`stageId` text NOT NULL,
	`challenge` text NOT NULL,
	`authenticatorData` text NOT NULL,
	`clientDataJSON` text NOT NULL,
	`signature` text NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`passkeyId`) REFERENCES `Passkey`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stageId`) REFERENCES `Stage`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `Evidence` ADD `signatureId` text REFERENCES `EvidenceSignature`(`id`);
