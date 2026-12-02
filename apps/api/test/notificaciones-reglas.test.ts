import type { NotificationId } from "@plataforma/shared";
import { describe, expect, it } from "vitest";
import { aNotificacion } from "../src/modules/notificaciones/rules.js";

const fila = {
  id: "n1" as NotificationId,
  category: "stage" as const,
  titleKey: "notifications.stage.completed",
  paramsJson: null,
  unitId: null,
  readAt: null,
  createdAt: new Date("2026-12-01T12:00:00Z")
};

describe("aNotificacion: la fila como sale al cliente", () => {
  it("sin params ni lectura: params vacíos y readAt null", () => {
    expect(aNotificacion(fila)).toEqual({
      id: "n1",
      category: "stage",
      titleKey: "notifications.stage.completed",
      params: {},
      unitId: null,
      readAt: null,
      createdAt: new Date("2026-12-01T12:00:00Z")
    });
  });

  it("con params y leída: los params parseados y readAt como fecha, no como número", () => {
    const leida = Date.parse("2026-12-01T13:00:00Z");
    const resultado = aNotificacion({
      ...fila,
      paramsJson: JSON.stringify({ unit: "UF 12", stage: 3 }),
      readAt: leida
    });

    expect(resultado.params).toEqual({ unit: "UF 12", stage: 3 });
    expect(resultado.readAt).toEqual(new Date(leida));
  });
});
