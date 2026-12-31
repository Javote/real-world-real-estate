-- D-110 — el estado del proyecto sale de sus etapas al leer, y la columna
-- `Project.status` no la lee ni la escribe nadie. Se va con sus dos triggers de
-- dominio (0016): SQLite no borra una columna que nombra un trigger.
DROP TRIGGER IF EXISTS `Project_status_insert`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `Project_status_update`;
--> statement-breakpoint
ALTER TABLE `Project` DROP COLUMN `status`;
