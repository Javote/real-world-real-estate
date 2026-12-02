-- AUDITORIA-2026-12-01 H6 y H12 (M8): la base conoce los dominios de estado. Hasta acá solo el código
-- impedía un `status` fuera de su enum o una combinación imposible, y ese código ya se equivocó (H4,
-- H5). `transicionar` es la primera capa; esta es la segunda: si dispara, el código está mal, y por
-- eso sale como 500 (`SQLITE_CONSTRAINT_TRIGGER` no es una restricción del cliente) y lo ve Sentry.
--
-- **Triggers y no `CHECK`**: SQLite no agrega un `CHECK` sin reconstruir la tabla, y con Turso vivo
-- eso es reescribir cada fila. Un trigger es aditivo. Los dominios son los enums de `packages/shared`,
-- copiados acá: `test/migration-0016-dominios-de-estado.test.ts` los compara.
--
-- **Cada trigger mira solo las escrituras de lo que guarda** (`INSERT` y `UPDATE OF` sus columnas).
-- Preprod (`propnexus-west`, medido el 2026-12-02 sobre el backup del día) tiene 12 filas que no
-- cumplen: 11 unidades `sold` sin comprador de Torre Volumen 1-3 (las "4 vendidas por obra" del
-- guion del video, 2026-09-21) y la 4B de Torre A, `available` con su `Contract` (se desvinculó a
-- propósito, con su rollback, en el mismo guion). Mainnet (`propnexus-mainnet`): cero. Ningún
-- trigger mira las filas que ya existen, y ninguna de esas 12 vuelve a escribir su estado o su
-- comprador por un camino del producto. Se dejan como están: la evidencia de M3 se grabó sobre ellas.
--
-- **`sold` sin `Contract` se fija en el `UPDATE`, no en el `INSERT`**: vender es un `UPDATE`, y la
-- aceptación inserta el contrato antes en el mismo lote. Al insertar no se puede (el contrato
-- referencia a la unidad, y SQLite no tiene restricciones diferidas): un seed planta la unidad y
-- después su contrato (`sembrarUnidadVendida`). Y al revés, la de H4 y H5: una unidad con contrato no
-- vuelve a `available` ni a `reserved`.
--
-- **Aditiva e idempotente** (regla 8): todo es `IF NOT EXISTS`, ninguna fila cambia.

-- H6, segunda capa: invitar ya reclama la unidad antes de insertar (M1). Mismo molde que
-- `CertifierInvitation_pending_key` (0011). `Invitation_unitId_idx` se queda: cubre las demás.
CREATE UNIQUE INDEX IF NOT EXISTS `Invitation_pending_key` ON `Invitation` (`unitId`) WHERE `status` = 'pending';
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Project_status_insert` BEFORE INSERT ON `Project`
BEGIN
	SELECT RAISE(ABORT, 'Project.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('planning', 'in_progress', 'delayed', 'completed');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Project_status_update` BEFORE UPDATE OF `status` ON `Project`
BEGIN
	SELECT RAISE(ABORT, 'Project.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('planning', 'in_progress', 'delayed', 'completed');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Stage_state_insert` BEFORE INSERT ON `Stage`
BEGIN
	SELECT RAISE(ABORT, 'Stage.state fuera de dominio')
	WHERE NEW.`state` NOT IN ('Pending', 'InProgress', 'Observed', 'Completed');
	SELECT RAISE(ABORT, 'Stage Completed sii certifiedAt')
	WHERE (NEW.`state` = 'Completed') <> (NEW.`certifiedAt` IS NOT NULL);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Stage_state_update` BEFORE UPDATE OF `state`, `certifiedAt` ON `Stage`
BEGIN
	SELECT RAISE(ABORT, 'Stage.state fuera de dominio')
	WHERE NEW.`state` NOT IN ('Pending', 'InProgress', 'Observed', 'Completed');
	SELECT RAISE(ABORT, 'Stage Completed sii certifiedAt')
	WHERE (NEW.`state` = 'Completed') <> (NEW.`certifiedAt` IS NOT NULL);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `OnChainEvent_status_insert` BEFORE INSERT ON `OnChainEvent`
BEGIN
	SELECT RAISE(ABORT, 'OnChainEvent.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('Pending', 'Confirmed', 'Failed');
	SELECT RAISE(ABORT, 'OnChainEvent Confirmed sin txid o sin blockTimestamp')
	WHERE NEW.`status` = 'Confirmed' AND (NEW.`txid` IS NULL OR NEW.`blockTimestamp` IS NULL);
	SELECT RAISE(ABORT, 'OnChainEvent Failed con txid')
	WHERE NEW.`status` = 'Failed' AND NEW.`txid` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `OnChainEvent_status_update` BEFORE UPDATE OF `status`, `txid`, `blockTimestamp` ON `OnChainEvent`
BEGIN
	SELECT RAISE(ABORT, 'OnChainEvent.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('Pending', 'Confirmed', 'Failed');
	SELECT RAISE(ABORT, 'OnChainEvent Confirmed sin txid o sin blockTimestamp')
	WHERE NEW.`status` = 'Confirmed' AND (NEW.`txid` IS NULL OR NEW.`blockTimestamp` IS NULL);
	SELECT RAISE(ABORT, 'OnChainEvent Failed con txid')
	WHERE NEW.`status` = 'Failed' AND NEW.`txid` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Unit_status_insert` BEFORE INSERT ON `Unit`
BEGIN
	SELECT RAISE(ABORT, 'Unit.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('available', 'reserved', 'sold', 'delivered');
	SELECT RAISE(ABORT, 'Unit sold sin investorId')
	WHERE NEW.`status` = 'sold' AND NEW.`investorId` IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Unit_status_update` BEFORE UPDATE OF `status`, `investorId` ON `Unit`
BEGIN
	SELECT RAISE(ABORT, 'Unit.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('available', 'reserved', 'sold', 'delivered');
	SELECT RAISE(ABORT, 'Unit sold sin investorId')
	WHERE NEW.`status` = 'sold' AND NEW.`investorId` IS NULL;
	SELECT RAISE(ABORT, 'Unit sold sin Contract')
	WHERE NEW.`status` = 'sold' AND OLD.`status` <> 'sold'
		AND NOT EXISTS (SELECT 1 FROM `Contract` WHERE `Contract`.`unitId` = NEW.`id`);
	SELECT RAISE(ABORT, 'Unit con Contract vuelve a la venta')
	WHERE NEW.`status` IN ('available', 'reserved')
		AND EXISTS (SELECT 1 FROM `Contract` WHERE `Contract`.`unitId` = NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Invitation_status_insert` BEFORE INSERT ON `Invitation`
BEGIN
	SELECT RAISE(ABORT, 'Invitation.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('pending', 'accepted', 'declined');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Invitation_status_update` BEFORE UPDATE OF `status` ON `Invitation`
BEGIN
	SELECT RAISE(ABORT, 'Invitation.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('pending', 'accepted', 'declined');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `CertifierInvitation_status_insert` BEFORE INSERT ON `CertifierInvitation`
BEGIN
	SELECT RAISE(ABORT, 'CertifierInvitation.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('pending', 'accepted', 'declined');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `CertifierInvitation_status_update` BEFORE UPDATE OF `status` ON `CertifierInvitation`
BEGIN
	SELECT RAISE(ABORT, 'CertifierInvitation.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('pending', 'accepted', 'declined');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Dossier_status_insert` BEFORE INSERT ON `Dossier`
BEGIN
	SELECT RAISE(ABORT, 'Dossier.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('compiled', 'signed', 'rejected');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Dossier_status_update` BEFORE UPDATE OF `status` ON `Dossier`
BEGIN
	SELECT RAISE(ABORT, 'Dossier.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('compiled', 'signed', 'rejected');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Dispute_status_insert` BEFORE INSERT ON `Dispute`
BEGIN
	SELECT RAISE(ABORT, 'Dispute.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('Open', 'Resolved');
	SELECT RAISE(ABORT, 'Dispute.outcome fuera de dominio')
	WHERE NEW.`outcome` NOT IN ('ReInspectionAgreed', 'RefundAgreed', 'Dismissed');
	SELECT RAISE(ABORT, 'Dispute Resolved sii outcome')
	WHERE (NEW.`status` = 'Resolved') <> (NEW.`outcome` IS NOT NULL);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `Dispute_status_update` BEFORE UPDATE OF `status`, `outcome` ON `Dispute`
BEGIN
	SELECT RAISE(ABORT, 'Dispute.status fuera de dominio')
	WHERE NEW.`status` NOT IN ('Open', 'Resolved');
	SELECT RAISE(ABORT, 'Dispute.outcome fuera de dominio')
	WHERE NEW.`outcome` NOT IN ('ReInspectionAgreed', 'RefundAgreed', 'Dismissed');
	SELECT RAISE(ABORT, 'Dispute Resolved sii outcome')
	WHERE (NEW.`status` = 'Resolved') <> (NEW.`outcome` IS NOT NULL);
END;
