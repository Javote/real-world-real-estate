import { Context, Effect, Layer } from "effect";
import type { OnChainEventRow } from "../../db/types.js";
import {
  type AnclajeInput,
  anchorCommitmentEvent,
  type Reanclable,
  reanclarDe
} from "../../domain/anchoring.js";
import { reconciliarParaLectura } from "../../domain/reconcile.js";

/**
 * El anclaje de `domain/anchoring.ts` y la reconciliación por lectura, como efectos. El `AnchorPort`
 * sigue detrás de ellos, sin cambios: una falla del puerto es un defecto, como hoy un `throw`.
 */
export interface ServicioAnchor {
  /** `anchorCommitmentEvent`: el evento `Pending` y su envío. */
  anclar(input: AnclajeInput): Effect.Effect<OnChainEventRow>;
  /** `reanclarDe`: reancla el evento de esa referencia si quedó sin anclar. */
  reanclarDe(eventType: Reanclable, referenceId: string): Effect.Effect<void>;
  /** `reconciliarParaLectura`: no falla nunca, la lectura sigue con lo que haya. */
  reconciliar(referenceId: string): Effect.Effect<void>;
}

export class Anchor extends Context.Service<Anchor, ServicioAnchor>()("@plataforma/api/Anchor") {
  static readonly layer = Layer.succeed(Anchor, {
    anclar: (input) => Effect.promise(() => anchorCommitmentEvent(input)),
    reanclarDe: (eventType, referenceId) =>
      Effect.promise(() => reanclarDe(eventType, referenceId)),
    reconciliar: (referenceId) => Effect.promise(() => reconciliarParaLectura({ referenceId }))
  });
}
