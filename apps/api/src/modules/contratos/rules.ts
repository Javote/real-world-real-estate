type Unido = { sha256Hash: string | null; uploadedAt: Date | null; confirmedAt: Date | null };

/** El documento vigente de un contrato leído con `leftJoin`, o `null` si todavía no se subió. */
export const documentoDe = ({ sha256Hash, uploadedAt, confirmedAt }: Unido) =>
  sha256Hash && uploadedAt ? { sha256Hash, uploadedAt, confirmedAt } : null;
