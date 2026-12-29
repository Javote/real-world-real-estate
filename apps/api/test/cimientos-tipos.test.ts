import {
  type Dossier,
  type DossierId,
  type NotarySignature,
  type NotificationId,
  type PendingDossier,
  type ProjectId,
  type Serialized,
  type StageId,
  stageIdSchema,
  type UnitId,
  unitIdSchema
} from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import { describe, expectTypeOf, it } from "vitest";
import { procedimiento } from "../src/platform/procedimiento.js";
import { ERRORES, type ErrorDeApi } from "../src/platform/servicios/errores.js";

// Las garantías de tipos de A1 (SPEC-613). Viven acá porque `packages/shared` no typechequea sus
// tests y `apps/api` sí (`tsconfig.typecheck.json`): si una deja de valer, `pnpm typecheck` falla.
describe("cimientos de A1 — lo que verifica tsc", () => {
  it("un id con marca no pasa por el de otra entidad, y sigue siendo un string", () => {
    const unidad = unitIdSchema.parse("u1");
    expectTypeOf(unidad).not.toMatchTypeOf<StageId>();
    expectTypeOf(stageIdSchema.parse("s1")).toEqualTypeOf<StageId>();
    expectTypeOf<UnitId>().toMatchTypeOf<string>();
    // @ts-expect-error — un string suelto no es un UnitId: se parsea con su schema
    const suelto: UnitId = "u1";
    void suelto;
  });

  it("Serialized deja un id con marca como está", () => {
    expectTypeOf<Serialized<{ unitId: UnitId }>>().toEqualTypeOf<{ unitId: UnitId }>();
  });

  it("un procedimiento oRPC no nace sin guard (SPEC-607)", () => {
    // @ts-expect-error — `procedimiento` exige el guard
    const sinGuard = () => procedimiento();
    expectTypeOf(sinGuard).toBeFunction();
  });

  it("un caso solo falla con un ErrorCode del inventario", () => {
    // @ts-expect-error — no está en ERROR_CODES
    void ERRORES.NO_EXISTE;
    expectTypeOf(new ERRORES.STAGE_NOT_FOUND()).toEqualTypeOf<ErrorDeApi<"STAGE_NOT_FOUND">>();
    expectTypeOf(new ERRORES.STAGE_NOT_FOUND()._tag).toEqualTypeOf<"STAGE_NOT_FOUND">();
  });

  it("las salidas del dossier llevan sus ids con marca (SPEC-615)", () => {
    expectTypeOf<Dossier["id"]>().toEqualTypeOf<DossierId>();
    expectTypeOf<Dossier["unitId"]>().toEqualTypeOf<UnitId>();
    expectTypeOf<Dossier["projectId"]>().toEqualTypeOf<ProjectId>();
    expectTypeOf<PendingDossier["dossierId"]>().toEqualTypeOf<DossierId>();
    expectTypeOf<NotarySignature["dossierId"]>().toEqualTypeOf<DossierId>();
  });

  it("las salidas de notificaciones llevan sus ids con marca (SPEC-616)", () => {
    type Notificacion = typeof Esquemas.Notificacion.Type;
    expectTypeOf<Notificacion["id"]>().toEqualTypeOf<NotificationId>();
    expectTypeOf<Notificacion["unitId"]>().toEqualTypeOf<UnitId | null>();
  });
});
