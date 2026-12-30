-- SPEC-902 G3-3b — el PDF del contrato que el developer y el comprador firmaron fuera de la plataforma.
--
-- Una fila por archivo subido. El vigente es el que no tiene `replacedAt`, y hay uno solo por contrato. Se
-- reemplaza hasta que el comprador lo confirma (`confirmedAt`, G3-3c): el anterior queda. No se guarda el
-- nombre del archivo, que suele traer el de una persona.
--
-- **Aditiva.** Una tabla nueva: los contratos de antes quedan sin documento, y así se muestran.
CREATE TABLE `ContractDocument` (
	`id` text PRIMARY KEY NOT NULL,
	`contractId` text NOT NULL,
	`uploadedById` text NOT NULL,
	`storagePath` text NOT NULL,
	`sha256Hash` text NOT NULL,
	`sizeBytes` integer NOT NULL,
	`uploadedAt` integer NOT NULL,
	`replacedAt` integer,
	`confirmedAt` integer,
	FOREIGN KEY (`contractId`) REFERENCES `Contract`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`uploadedById`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ContractDocument_vigente_key` ON `ContractDocument` (`contractId`) WHERE `replacedAt` IS NULL;
