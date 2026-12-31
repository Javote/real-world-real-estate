// SPEC-502: el desacuerdo entre las partes de un stage. Nunca se ancla ni mueve valor (D-021).

export const DISPUTE_STATUSES = ["Open", "Resolved"] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

/** Cerrado, no texto libre: `disputeRate` y el reporte del milestone distinguen el desenlace. */
export const DISPUTE_OUTCOMES = ["ReInspectionAgreed", "RefundAgreed", "Dismissed"] as const;
export type DisputeOutcome = (typeof DISPUTE_OUTCOMES)[number];
