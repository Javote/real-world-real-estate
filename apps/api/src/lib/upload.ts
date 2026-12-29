import fs from "node:fs";
import path from "node:path";
import { PROJECT_COVER_MAX_FILE_BYTES } from "@plataforma/shared";
import multer from "multer";
import { createId } from "../db/id.js";
import { entorno } from "../platform/config.js";

const uploadDir = path.resolve(
  entorno().UPLOAD_DIR ?? path.resolve(import.meta.dirname, "..", "..", "uploads")
);

/** Dónde se baja un archivo que llega; con el storage en disco, también donde queda. */
export const rutaDeSubida = (nombre: string) => path.join(uploadDir, nombre);

fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, _file, cb) => {
    cb(null, createId());
  }
});

export const uploadProjectCoverFile = multer({
  storage,
  limits: {
    fileSize: PROJECT_COVER_MAX_FILE_BYTES,
    files: 1
  }
}).single("file");
