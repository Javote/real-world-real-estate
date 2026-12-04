import { oc } from "@orpc/contract";
import { z } from "zod";
import { publicDossierSchema } from "../dossier";
import { cuidParamSchema, hex64ParamSchema } from "../params";
import type { MetaDeProcedimiento } from "./guard";

const base = oc.$meta<MetaDeProcedimiento>({});

const DUEÑO_DE_LA_UNIDAD = {
  guard: { roles: ["admin", "buyer"], acceso: { dueño: { via: "Unit", param: "id" } } }
} satisfies MetaDeProcedimiento;

const NO_ENCONTRADO = { NOT_FOUND: { status: 404, message: "Dossier not found" } };
const porId = z.strictObject({ id: cuidParamSchema });

/** Un archivo en la respuesta: el handler devuelve un `File` y oRPC lo manda como binario. */
type Binario = { readonly size: number; readonly type: string };
const binario = z.custom<Binario>(
  (v) => typeof v === "object" && v !== null && "arrayBuffer" in v && "size" in v
);

export const dossierContrato = {
  investor: {
    exportar: base
      .route({
        method: "GET",
        path: "/investor/units/{id}/dossier/export.pdf",
        outputStructure: "detailed"
      })
      .meta({ ...DUEÑO_DE_LA_UNIDAD, agente: "lectura" })
      .errors(NO_ENCONTRADO)
      .input(porId)
      .output(z.object({ headers: z.record(z.string(), z.string()).optional(), body: binario }))
  },

  publico: {
    dossier: base
      .route({ method: "GET", path: "/public/dossier/{shareToken}" })
      .meta({ guard: { sinSesion: true }, agente: "nunca" })
      .errors(NO_ENCONTRADO)
      .input(z.strictObject({ shareToken: hex64ParamSchema }))
      .output(publicDossierSchema)
  }
};
