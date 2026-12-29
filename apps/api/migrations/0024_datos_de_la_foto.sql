-- SPEC-902 GM-2 — la hora y el GPS que la foto declara en su EXIF.
--
-- Son editables: los declara la foto y nadie los verificó. La hora es la del reloj de la cámara, como
-- texto y sin convertir, porque el EXIF casi nunca dice la zona. El GPS va en millonésimas de grado.
--
-- **Aditiva.** Nulas en lo ya subido, en los PDF y en toda foto que no los traiga.
ALTER TABLE `Evidence` ADD `photoTakenAt` text;
--> statement-breakpoint
ALTER TABLE `Evidence` ADD `photoLatitudeE6` integer;
--> statement-breakpoint
ALTER TABLE `Evidence` ADD `photoLongitudeE6` integer;
