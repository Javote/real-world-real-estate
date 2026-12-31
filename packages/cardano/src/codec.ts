import { Constr, Data } from "@lucid-evolution/lucid";
import {
  type SignerSet,
  type StageDatum,
  type StagePolicy,
  type StageState,
  stageDatumSchema
} from "@plataforma/shared";
import { AnchorRejectedError } from "./port";

// v1 (los hilos del piloto) tiene 7 campos; v2 suma la política (D-112).
const STAGE_DATUM_FIELDS_V1 = 7;
const STAGE_DATUM_FIELDS_V2 = 8;

// Los índices salen del orden de declaración en contracts/lib/propnexus/fsm.ak: no son libres.
const STAGE_STATE_INDEX: Record<StageState, number> = {
  Pending: 0,
  InProgress: 1,
  Observed: 2,
  Completed: 3
};

const STATE_BY_INDEX = Object.entries(STAGE_STATE_INDEX).reduce<Record<number, StageState>>(
  (acc, [state, index]) => {
    acc[index] = state as StageState;
    return acc;
  },
  {}
);

function boolToData(value: boolean): Constr<Data> {
  return new Constr(value ? 1 : 0, []);
}

function stateToData(state: StageState): Constr<Data> {
  return new Constr(STAGE_STATE_INDEX[state], []);
}

function signerSetToData(set: SignerSet): Constr<Data> {
  return new Constr(0, [set.keys, BigInt(set.threshold)]);
}

function policyToData(policy: StagePolicy): Constr<Data> {
  return new Constr(0, [
    signerSetToData(policy.start),
    signerSetToData(policy.review),
    signerSetToData(policy.fallback),
    BigInt(policy.deadline),
    BigInt(policy.weightBps)
  ]);
}

export function stageDatumToData(datum: StageDatum): Constr<Data> {
  const campos: Data[] = [
    datum.projectRef,
    datum.stageRef,
    BigInt(datum.sequenceOrder),
    boolToData(datum.validationCritical),
    stateToData(datum.state),
    datum.evidenceRoot,
    BigInt(datum.completedAt)
  ];
  if (datum.policy) campos.push(policyToData(datum.policy));
  return new Constr(0, campos);
}

export function encodeStageDatum(datum: StageDatum): string {
  return Data.to(stageDatumToData(datum));
}

export function decodeStageDatum(hex: string): StageDatum {
  const data = Data.from(hex);
  if (!(data instanceof Constr) || data.index !== 0) {
    throw new AnchorRejectedError(
      "El datum no es un StageDatum: no es el constructor 0",
      "BAD_DATUM"
    );
  }
  if (
    data.fields.length !== STAGE_DATUM_FIELDS_V1 &&
    data.fields.length !== STAGE_DATUM_FIELDS_V2
  ) {
    throw new AnchorRejectedError(
      `El datum tiene ${data.fields.length} campos y un StageDatum tiene ${STAGE_DATUM_FIELDS_V1} (v1) o ${STAGE_DATUM_FIELDS_V2} (v2)`,
      "BAD_DATUM"
    );
  }
  const [projectRef, stageRef, sequenceOrder, critical, state, evidenceRoot, completedAt, policy] =
    data.fields;

  const leido = stageDatumSchema.safeParse({
    projectRef,
    stageRef,
    sequenceOrder: enteroDeData(sequenceOrder),
    validationCritical: boolDeData(critical),
    state: estadoDeData(state),
    evidenceRoot,
    completedAt: enteroDeData(completedAt),
    ...(policy === undefined ? {} : { policy: politicaDeData(policy) })
  });
  if (!leido.success) {
    const campos = leido.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new AnchorRejectedError(
      `El datum no cierra con stageDatumSchema: ${campos}`,
      "BAD_DATUM"
    );
  }
  return leido.data;
}

// Lo que no tiene la forma esperada se devuelve tal cual, para que lo rechace el schema.
function enteroDeData(valor: Data | undefined): unknown {
  return typeof valor === "bigint" ? Number(valor) : valor;
}

function signerSetDeData(valor: Data | undefined): unknown {
  if (!(valor instanceof Constr) || valor.index !== 0 || valor.fields.length !== 2) return valor;
  const [keys, threshold] = valor.fields;
  return { keys, threshold: enteroDeData(threshold) };
}

function politicaDeData(valor: Data): unknown {
  if (!(valor instanceof Constr) || valor.index !== 0 || valor.fields.length !== 5) return valor;
  const [start, review, fallback, deadline, weightBps] = valor.fields;
  return {
    start: signerSetDeData(start),
    review: signerSetDeData(review),
    fallback: signerSetDeData(fallback),
    deadline: enteroDeData(deadline),
    weightBps: enteroDeData(weightBps)
  };
}

function boolDeData(valor: Data | undefined): unknown {
  if (!(valor instanceof Constr) || valor.fields.length !== 0) return valor;
  if (valor.index === 0) return false;
  if (valor.index === 1) return true;
  return valor;
}

function estadoDeData(valor: Data | undefined): unknown {
  if (!(valor instanceof Constr) || valor.fields.length !== 0) return valor;
  const estado = STATE_BY_INDEX[valor.index];
  if (estado === undefined) {
    throw new AnchorRejectedError(
      `Índice de estado desconocido en el datum: ${valor.index}`,
      "BAD_DATUM"
    );
  }
  return estado;
}

export function encodeAdvanceRedeemer(input: {
  to: StageState;
  completion: { evidenceRoot: string; now: number } | null;
}): string {
  const completion =
    input.completion === null
      ? new Constr(1, [])
      : new Constr(0, [
          new Constr(0, [input.completion.evidenceRoot, BigInt(input.completion.now)])
        ]);

  return Data.to(new Constr(0, [stateToData(input.to), completion]));
}

export function encodeInitRedeemer(): string {
  return Data.to(new Constr(0, []));
}
