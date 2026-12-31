-- SPEC-701 R3 — la clave de idempotencia de las altas (proyecto, unidades e
-- invitaciones). Un agente que corta a los 15 s reintenta, y la web reintenta
-- después de un error de red: con la misma clave, la segunda request devuelve
-- la respuesta de la primera en vez de crear otra vez.
--
-- La fila es el reclamo: la inserta la primera request, y el índice único
-- `(userId, key)` hace que gane una sola. Mientras corre, `statusCode` y
-- `respuesta` son nulos (la segunda recibe 409); al terminar con un 2xx
-- guardan lo que se respondió, y un error borra la fila para que el reintento
-- corra de nuevo. `ruta` y `huella` (el SHA-256 del body) son lo que la clave
-- prometió: otra ruta u otro body con la misma clave es 409, no la respuesta
-- de otra alta.
--
-- **Aditiva.** Tabla nueva: ninguna fila existente cambia.
CREATE TABLE `IdempotencyKey` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`key` text NOT NULL,
	`ruta` text NOT NULL,
	`huella` text NOT NULL,
	`statusCode` integer,
	`respuesta` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `IdempotencyKey_userId_key_key` ON `IdempotencyKey` (`userId`, `key`);
