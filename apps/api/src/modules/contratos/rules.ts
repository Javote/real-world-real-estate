import { commitmentOf } from "../../domain/anchoring.js";

type Unido = {
  sha256Hash: string | null;
  uploadedAt: Date | null;
  confirmedAt: Date | null;
  documentTxid: string | null;
};

/** El documento vigente de un contrato leído con `leftJoin`, o `null` si todavía no se subió. */
export const documentoDe = ({ sha256Hash, uploadedAt, confirmedAt, documentTxid }: Unido) =>
  sha256Hash && uploadedAt ? { sha256Hash, uploadedAt, confirmedAt, txid: documentTxid } : null;

/** Lo único del contrato que va a la cadena: una huella que se rehace teniendo estos cuatro datos. */
export const commitmentDelContrato = (contrato: {
  contractId: string;
  sha256Hash: string;
  totalMinorUnits: number;
  currency: string;
}) => commitmentOf(contrato);
