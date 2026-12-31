import fs from "node:fs";
import path from "node:path";
import { entorno } from "../platform/config.js";

const uploadDir = path.resolve(
  entorno().UPLOAD_DIR ?? path.resolve(import.meta.dirname, "..", "..", "uploads")
);

/** Dónde se baja un archivo que llega; con el storage en disco, también donde queda. */
export const rutaDeSubida = (nombre: string) => path.join(uploadDir, nombre);

fs.mkdirSync(uploadDir, { recursive: true });
