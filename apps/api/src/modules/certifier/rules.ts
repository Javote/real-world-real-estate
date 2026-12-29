import type { StageState } from "@plataforma/shared";

export function conteoPorEstado(etapas: readonly { state: StageState }[]) {
  const en = (estado: StageState) => etapas.filter((e) => e.state === estado).length;
  return {
    assigned: en("InProgress"),
    certified: en("Completed"),
    observed: en("Observed"),
    totalStages: etapas.length
  };
}
