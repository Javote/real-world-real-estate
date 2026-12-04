-- D-112, SPEC-901 F3 — el peso de cada etapa en el avance y la política de su
-- hilo v2 (quién firma, hasta cuándo).
--
-- `Stage.weightBps`: puntos básicos; las etapas de un proyecto suman 10000. Las
-- que ya existen se reparten en partes iguales y el resto va a la última, así
-- el avance de los proyectos de hoy no cambia (completadas sobre total). Una
-- fila nueva sin peso toma 1000, el de cada etapa del catálogo.
--
-- `StagePolicy`: una fila por etapa cuyo hilo es v2. Sin fila, el hilo es v1
-- (los del piloto, acuñados antes de esta migración). `signers` es el JSON de
-- `firmantesDeLaEtapaSchema` (un conjunto ausente es el operador) y `deadline`,
-- POSIX ms del plazo, 0 sin plazo: los dos van tal cual al datum.
--
-- **Aditiva.** Una columna y una tabla nuevas; ninguna fila pierde nada.
ALTER TABLE `Stage` ADD `weightBps` integer DEFAULT 1000 NOT NULL;
--> statement-breakpoint
UPDATE `Stage` SET `weightBps` = 10000 / (
	SELECT count(*) FROM `Stage` AS `otra` WHERE `otra`.`projectId` = `Stage`.`projectId`
);
--> statement-breakpoint
UPDATE `Stage` SET `weightBps` = `weightBps` + 10000 - (
	SELECT sum(`otra`.`weightBps`) FROM `Stage` AS `otra` WHERE `otra`.`projectId` = `Stage`.`projectId`
)
WHERE `sequenceOrder` = (
	SELECT max(`otra`.`sequenceOrder`) FROM `Stage` AS `otra` WHERE `otra`.`projectId` = `Stage`.`projectId`
);
--> statement-breakpoint
CREATE TABLE `StagePolicy` (
	`stageId` text PRIMARY KEY NOT NULL,
	`signers` text NOT NULL,
	`deadline` integer DEFAULT 0 NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`stageId`) REFERENCES `Stage`(`id`) ON UPDATE no action ON DELETE cascade
);
