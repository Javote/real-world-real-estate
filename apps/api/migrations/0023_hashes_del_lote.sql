-- SPEC-902 G0-1 — la firma de un lote guarda qué firmó.
--
-- El challenge es el SHA-256 de la etapa y de los hashes del pedido, en orden. Sin la lista no se puede
-- rehacer: cubre también los archivos que la API rechazó, que no dejan fila. Nula en las firmas de antes.
--
-- **Aditiva.** El índice es para leer la última observación de una etapa sin recorrer el registro entero.
ALTER TABLE `EvidenceSignature` ADD `sha256Hashes` text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `AuditLog_entityId_idx` ON `AuditLog` (`entityId`);
