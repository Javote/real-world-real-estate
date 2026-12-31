-- SPEC-902 GM-1 — el notario deja constancia de cada sección del dossier que revisó.
--
-- Una fila por constancia, y no se borra ni se edita. `masterHash` y `contractSha256` son lo que tenía a la
-- vista: si el dossier o el PDF del contrato cambian, la constancia queda y deja de valer para lo nuevo. La
-- de identidad no depende de ellos. Ningún documento de identidad se guarda.
--
-- **Aditiva.** Una tabla nueva: los dossiers de antes quedan sin secciones revisadas, y así se muestran.
CREATE TABLE `DossierSectionReview` (
	`id` text PRIMARY KEY NOT NULL,
	`dossierId` text NOT NULL,
	`section` text NOT NULL CHECK (`section` IN ('identity', 'legal', 'financial')),
	`masterHash` text NOT NULL,
	`contractSha256` text,
	`reviewedById` text NOT NULL,
	`reviewedAt` integer NOT NULL,
	FOREIGN KEY (`dossierId`) REFERENCES `Dossier`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reviewedById`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `DossierSectionReview_lo_visto_key` ON `DossierSectionReview` (`dossierId`, `section`, `masterHash`, coalesce(`contractSha256`, ''));
