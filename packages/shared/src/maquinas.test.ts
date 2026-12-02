import { describe, expect, it } from "vitest";
import { DISPUTE_STATUSES } from "./disputes";
import { DOSSIER_STATUSES } from "./dossier";
import { INVITATION_STATUSES } from "./invitation";
import {
  DOMINIO_PROYECTO,
  DOMINIO_UNIDAD,
  MAQUINA_ANCLAJE,
  MAQUINA_DISPUTA,
  MAQUINA_DOSSIER,
  MAQUINA_INVITACION,
  MAQUINA_UNIDAD,
  type Maquina
} from "./maquinas";
import { PROJECT_STATUSES } from "./project";
import { ONCHAIN_EVENT_STATUSES } from "./stage";
import { UNIT_STATUSES } from "./unit";

const estadosDe = (m: Maquina<string>) =>
  new Set(Object.values(m).flatMap((e) => [...e.desde, e.hacia]));

describe("las máquinas de estado", () => {
  it.each([
    ["invitación", MAQUINA_INVITACION, INVITATION_STATUSES],
    ["unidad", MAQUINA_UNIDAD, UNIT_STATUSES],
    ["dossier", MAQUINA_DOSSIER, DOSSIER_STATUSES],
    ["disputa", MAQUINA_DISPUTA, DISPUTE_STATUSES],
    ["anclaje", MAQUINA_ANCLAJE, ONCHAIN_EVENT_STATUSES]
  ] as const)("la de %s solo usa estados de su enum", (_, maquina, enumerado) => {
    for (const estado of estadosDe(maquina)) expect(enumerado).toContain(estado);
  });

  it("ningún evento sale de un estado al mismo estado, salvo reclamar un anclaje", () => {
    const { reclamar: _, ...anclaje } = MAQUINA_ANCLAJE;
    for (const m of [
      MAQUINA_INVITACION,
      MAQUINA_UNIDAD,
      MAQUINA_DOSSIER,
      MAQUINA_DISPUTA,
      anclaje
    ] as Maquina<string>[]) {
      for (const evento of Object.values(m)) expect(evento.desde).not.toContain(evento.hacia);
    }
  });

  it("una invitación respondida no vuelve a cambiar", () => {
    for (const evento of Object.values(MAQUINA_INVITACION))
      expect(evento.desde).toEqual(["pending"]);
  });

  it("una unidad vendida no sale de sold", () => {
    for (const evento of Object.values(MAQUINA_UNIDAD)) expect(evento.desde).not.toContain("sold");
  });

  it("un dossier firmado no sale de signed, y firmar y rechazar solo parten de compiled", () => {
    for (const evento of Object.values(MAQUINA_DOSSIER))
      expect(evento.desde).not.toContain("signed");
    expect(MAQUINA_DOSSIER.firmar.desde).toEqual(["compiled"]);
    expect(MAQUINA_DOSSIER.rechazar.desde).toEqual(["compiled"]);
  });

  it("un anclaje confirmado no sale de Confirmed", () => {
    for (const evento of Object.values(MAQUINA_ANCLAJE))
      expect(evento.desde).not.toContain("Confirmed");
  });

  it("una disputa resuelta no sale de Resolved", () => {
    for (const evento of Object.values(MAQUINA_DISPUTA))
      expect(evento.desde).not.toContain("Resolved");
  });
});

describe("los estados sin evento de entrada (P9)", () => {
  it.each([
    ["unidad", DOMINIO_UNIDAD, MAQUINA_UNIDAD, UNIT_STATUSES],
    ["proyecto", DOMINIO_PROYECTO, {}, PROJECT_STATUSES]
  ] as const)(
    "todo estado de la %s nace, es destino de un evento o está declarado sin entrada",
    (_, dominio, maquina, enumerado) => {
      const destinos: string[] = Object.values(maquina as Maquina<string>).map((e) => e.hacia);
      const sinEntrada: readonly string[] = dominio.sinEventoDeEntrada;

      expect(sinEntrada.filter((e) => destinos.includes(e))).toEqual([]);
      expect(sinEntrada).not.toContain(dominio.inicial);
      expect(new Set([dominio.inicial, ...destinos, ...sinEntrada])).toEqual(new Set(enumerado));
    }
  );
});
