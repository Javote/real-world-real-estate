import type { AuditEntityType } from "@plataforma/shared";
import { Audit } from "../../platform/servicios/audit.js";

type Apertura = {
  actorUserId: string;
  entityType: Extract<AuditEntityType, "Unit" | "Stage" | "Evidence">;
  entityId: string;
  view: "timeline" | "stage" | "document" | "proof" | "download";
};

/** Que alguien abrió algo a propósito. Del contenido va solo qué vista fue: ningún nombre. */
export const registrar = ({ view, ...quienYQue }: Apertura) =>
  Audit.use((audit) =>
    audit.registrar({ ...quienYQue, action: "ITEM_OPENED", metadata: { view } })
  );
