-- Las lecturas por proyecto de estas tres tablas las recorrían enteras. El de `OnChainEvent` no lleva
-- `status`: con `(status, projectId)`, la reconciliación de cada lectura deja de cortar en el índice de
-- `status`, que casi siempre no tiene nada pendiente, y resuelve antes los proyectos del usuario.
CREATE INDEX IF NOT EXISTS `OnChainEvent_projectId_idx` ON `OnChainEvent` (`projectId`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ProjectMember_projectId_idx` ON `ProjectMember` (`projectId`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `CertifierInvitation_projectId_idx` ON `CertifierInvitation` (`projectId`);
--> statement-breakpoint
-- Prefijos de otro índice: `(stageId, eventIndex)` y la clave primaria `(userId, projectId)`.
DROP INDEX IF EXISTS `OnChainEvent_stageId_idx`;
--> statement-breakpoint
DROP INDEX IF EXISTS `Favorite_userId_idx`;
