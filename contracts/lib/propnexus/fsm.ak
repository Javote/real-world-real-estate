//// Núcleo puro de la FSM de stages de obra: tipos, tabla de transiciones y
//// reglas del datum. Sin contexto de transacción, para que se pruebe barato
//// (D-008: el validador es cáscara delgada sobre esto).
////
//// La FSM es la de `M1-D2/3-milestone-lifecycle.puml`, ratificada por D-020:
////
////   Pending → InProgress → Completed        (Completed es TERMINAL)
////                ↑↓
////             Observed                      (remediación, no estado final)
////
//// **Qué significa cada estado: a quién le toca** (D-020, tabla completa ahí).
//// Los cuatro no son cuatro momentos de la obra — son de quién es el turno, y
//// por eso `Pending` e `InProgress` NO son redundantes aunque lo parezcan:
////
////   Pending      espera al developer  · declarada y anclada; nada en el registro
////   InProgress   espera al certifier  · hay evidencia; nadie la juzgó
////   Observed     espera al developer  · el certifier encontró un problema
////   Completed    no espera a nadie    · cerrada, con el root del bundle en el datum
////
//// **El validador no sabe nada de esos roles, y está bien.** Acá todo lo firma
//// el `admin` (la wallet de servicio; whitepaper §System Overview), así que
//// quién tenía derecho a pedir cada transición es una regla off-chain que vive
//// en `apps/api` — no una que este archivo pueda ni deba hacer cumplir. Lo que
//// el validador garantiza es que la SECUENCIA sea legal y que nadie la
//// reescriba después; quién la pidió lo garantiza `authorize()`.
////
//// El datum sale de `M1-D2/2-core-domain-model.puml` (entidad `Milestone`),
//// menos todo lo que sea legible: on-chain van refs opacas, un commitment y
//// un timestamp — nunca nombres (whitepaper §On-Chain/Off-Chain Boundaries y
//// regla 2 de `CLAUDE.md`).

use aiken/cbor
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/fuzz
use aiken/primitive/bytearray

/// Estados del stage. `Completed`, no `Certified`: la plataforma no certifica
/// (D-020 sobre D-026). La etiqueta que ve el usuario sale del i18n.
pub type StageState {
  Pending
  InProgress
  Observed
  Completed
}

/// Lo que M1-D2 llama `Milestone`, sin los campos que no pueden salir del
/// off-chain. `name` se queda afuera a propósito.
pub type StageDatum {
  /// Ref opaca al proyecto (el id off-chain como bytes). Sin PII.
  project_ref: ByteArray,
  /// Ref opaca al stage (`milestone_id` de M1-D2). Sin PII.
  stage_ref: ByteArray,
  /// Orden del stage dentro del proyecto (`sequence_order` de M1-D2).
  sequence_order: Int,
  /// `validation_critical` de M1-D2: si es True, completar exige evidencia.
  validation_critical: Bool,
  state: StageState,
  /// `bundle_commitment_hash` del `EvidenceBundle` que sustenta la
  /// completitud (M1-D2). Vacío hasta `Completed`; 32 bytes cuando existe.
  evidence_root: ByteArray,
  /// POSIX ms del cierre (`certified_at` de M1-D2). 0 hasta `Completed`.
  completed_at: Int,
  /// Quién firma cada transición, hasta cuándo, y cuánto pesa el stage en el
  /// avance del proyecto (D-112). Se fija al acuñar y no cambia nunca.
  policy: StagePolicy,
}

/// Un conjunto de firmantes con umbral M-de-N.
pub type SignerSet {
  keys: List<VerificationKeyHash>,
  threshold: Int,
}

/// La política del stage (D-112, `SPEC-901`). El `admin` firma siempre, por
/// fuera de esto: estas son las firmas que se suman a la suya.
pub type StagePolicy {
  /// Arrancar y retomar (`→ InProgress`): el lado del developer.
  start: SignerSet,
  /// Juzgar (`→ Observed`, `→ Completed`): el lado del certifier.
  review: SignerSet,
  /// Quién puede firmar cualquier transición una vez vencido el plazo.
  fallback: SignerSet,
  /// POSIX ms a partir del cual alcanza `fallback`. 0 = sin plazo.
  deadline: Int,
  /// Peso del stage en el avance del proyecto, en puntos básicos.
  weight_bps: Int,
}

/// Datos que solo tienen sentido al completar. Presente exactamente cuando la
/// transición va a `Completed`.
pub type Completion {
  evidence_root: ByteArray,
  now: Int,
}

pub type StageRedeemer {
  Advance { to: StageState, completion: Option<Completion> }
}

/// Lo único que se puede hacer con la policy: **acuñar el hilo**.
///
/// No hay `Retire`/burn a propósito. Quemar el thread token sería borrar la
/// historia de un stage, y el punto entero del hilo es que ni el operador pueda
/// hacer eso (D-008). El hilo es append-only, como el `AuditLog`.
pub type MintAction {
  Init
}

/// Largo de un SHA-256 / Merkle root en bytes.
pub const commitment_length: Int = 32

/// Largo de un `VerificationKeyHash` (blake2b-224).
pub const key_hash_length: Int = 28

/// 100 % en puntos básicos: el techo del peso de un stage.
pub const total_weight_bps: Int = 10_000

/// Largo máximo de una ref opaca. Son 32 porque `stage_ref` es además el
/// **asset name** del thread token, y Cardano no acepta más que eso.
pub const max_ref_length: Int = 32

/// **La tabla de transiciones.** Espejo 1:1 del backend: si cambia una,
/// cambian las dos en el mismo commit.
pub fn valid_transition(from: StageState, to: StageState) -> Bool {
  when from is {
    Pending -> to == InProgress
    InProgress -> to == Observed || to == Completed
    Observed -> to == InProgress
    Completed -> False
  }
}

/// La identidad del stage no cambia nunca: quien gasta el UTxO no puede
/// reescribir a qué stage pertenece ni si era crítico.
pub fn identity_preserved(old: StageDatum, new: StageDatum) -> Bool {
  and {
    new.project_ref == old.project_ref,
    new.stage_ref == old.stage_ref,
    new.sequence_order == old.sequence_order,
    new.validation_critical == old.validation_critical,
    new.policy == old.policy,
  }
}

/// Whitepaper §Signature and Certification Rules: *"Milestones designated as
/// validation-critical cannot reach Certified status unless their required
/// evidence set is complete"*. Acá eso es: sin commitment de evidencia, un
/// stage crítico no llega a `Completed`.
pub fn completion_evidence_ok(
  validation_critical: Bool,
  evidence_root: ByteArray,
) -> Bool {
  if validation_critical {
    bytearray.length(evidence_root) == commitment_length
  } else {
    True
  }
}

/// Regla completa de evolución del datum, sin mirar la transacción.
pub fn valid_datum_evolution(
  old: StageDatum,
  new: StageDatum,
  to: StageState,
  completion: Option<Completion>,
) -> Bool {
  and {
    new.state == to,
    valid_transition(old.state, to),
    identity_preserved(old, new),
    when completion is {
      // Completar: la evidencia y el timestamp entran por el redeemer y
      // quedan escritos en el datum.
      Some(Completion { evidence_root, now }) -> and {
          to == Completed,
          new.evidence_root == evidence_root,
          new.completed_at == now,
          now > 0,
          completion_evidence_ok(old.validation_critical, evidence_root),
        }
      // Cualquier otra transición no toca evidencia ni fecha de cierre.
      None -> and {
          to != Completed,
          new.evidence_root == old.evidence_root,
          new.completed_at == old.completed_at,
        }
    },
  }
}

fn valid_ref(ref: ByteArray) -> Bool {
  let len = bytearray.length(ref)
  and {
    len > 0,
    len <= max_ref_length,
  }
}

/// Reglas del **nacimiento** del hilo. Sin esto, el primer UTxO lo crea el
/// operador con el datum que quiera —arrancar en `Completed`, con fecha de
/// hace un año— y el validador de transiciones preservaría esa mentira
/// prolijamente para siempre.
pub fn valid_initial_datum(d: StageDatum) -> Bool {
  and {
    d.state == Pending,
    d.evidence_root == "",
    d.completed_at == 0,
    d.sequence_order > 0,
    valid_ref(d.project_ref),
    valid_ref(d.stage_ref),
    valid_policy(d.policy),
  }
}

/// Un umbral que se puede alcanzar y no se puede inflar: sin la unicidad, una
/// clave repetida contaría dos veces hacia un 2-de-2.
pub fn valid_signer_set(s: SignerSet) -> Bool {
  and {
    s.threshold >= 1,
    s.threshold <= list.length(s.keys),
    list.all(s.keys, fn(k) { bytearray.length(k) == key_hash_length }),
    list.unique(s.keys) == s.keys,
  }
}

/// Que los pesos de un proyecto sumen 10000 no se ve desde un solo hilo: lo
/// exige el alta, off-chain (`SPEC-901`, invariante 4).
pub fn valid_policy(p: StagePolicy) -> Bool {
  and {
    valid_signer_set(p.start),
    valid_signer_set(p.review),
    valid_signer_set(p.fallback),
    p.deadline >= 0,
    p.weight_bps >= 1,
    p.weight_bps <= total_weight_bps,
  }
}

/// Cuántas claves del conjunto firmaron alcanzan el umbral.
pub fn signed_by(s: SignerSet, signatories: List<VerificationKeyHash>) -> Bool {
  list.count(s.keys, fn(k) { list.has(signatories, k) }) >= s.threshold
}

/// El plazo venció si existe y el momento más temprano en que la transacción
/// puede entrar a un bloque ya lo pasó.
pub fn deadline_passed(deadline: Int, earliest: Int) -> Bool {
  and {
    deadline > 0,
    earliest > deadline,
  }
}

/// **Quién puede firmar cada transición.** Arrancar y retomar los firma
/// `start`; juzgar, `review`. Vencido el plazo, alcanza `fallback`: esa es la
/// rama de respaldo, y no agrega estados a la FSM.
pub fn authorized(
  p: StagePolicy,
  to: StageState,
  signatories: List<VerificationKeyHash>,
  after_deadline: Bool,
) -> Bool {
  or {
    and {
      to == InProgress,
      signed_by(p.start, signatories),
    },
    and {
      to != InProgress,
      signed_by(p.review, signatories),
    },
    and {
      after_deadline,
      signed_by(p.fallback, signatories),
    },
  }
}

// ── Tests: la tabla de transiciones, exhaustiva (4 × 4) ──────────────────
//
// Los 4 caminos válidos y los 12 inválidos. Que estén los 16 es lo que hace
// demostrable el criterio 2 del SOM: no hay par sin test.

test t_pending_to_in_progress() {
  valid_transition(Pending, InProgress)
}

test t_pending_to_pending() {
  !valid_transition(Pending, Pending)
}

test t_pending_to_observed() {
  !valid_transition(Pending, Observed)
}

test t_pending_to_completed() {
  !valid_transition(Pending, Completed)
}

test t_in_progress_to_completed() {
  valid_transition(InProgress, Completed)
}

test t_in_progress_to_observed() {
  valid_transition(InProgress, Observed)
}

test t_in_progress_to_pending() {
  !valid_transition(InProgress, Pending)
}

test t_in_progress_to_in_progress() {
  !valid_transition(InProgress, InProgress)
}

test t_observed_to_in_progress() {
  valid_transition(Observed, InProgress)
}

test t_observed_to_completed() {
  !valid_transition(Observed, Completed)
}

test t_observed_to_pending() {
  !valid_transition(Observed, Pending)
}

test t_observed_to_observed() {
  !valid_transition(Observed, Observed)
}

test t_completed_is_terminal_to_pending() {
  !valid_transition(Completed, Pending)
}

test t_completed_is_terminal_to_in_progress() {
  !valid_transition(Completed, InProgress)
}

test t_completed_is_terminal_to_observed() {
  !valid_transition(Completed, Observed)
}

test t_completed_is_terminal_to_completed() {
  !valid_transition(Completed, Completed)
}

// ── Tests: reglas del datum ──────────────────────────────────────────────

const root: ByteArray =
  #"1111111111111111111111111111111111111111111111111111111111111111"

const key_a: VerificationKeyHash =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const key_b: VerificationKeyHash =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const key_c: VerificationKeyHash =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

fn one_of(key: VerificationKeyHash) -> SignerSet {
  SignerSet { keys: [key], threshold: 1 }
}

/// Una política con los tres conjuntos distintos, para que una firma de uno
/// no pueda pasar por la de otro: `start` = A, `review` = B, `fallback` = C,
/// plazo en 1000.
fn sample_policy() -> StagePolicy {
  StagePolicy {
    start: one_of(key_a),
    review: one_of(key_b),
    fallback: one_of(key_c),
    deadline: 1000,
    weight_bps: 1000,
  }
}

fn sample(state: StageState, critical: Bool) -> StageDatum {
  StageDatum {
    project_ref: #"70726f6a656374",
    stage_ref: #"7374616765",
    sequence_order: 1,
    validation_critical: critical,
    state,
    evidence_root: "",
    completed_at: 0,
    policy: sample_policy(),
  }
}

test t_identity_preserved_ok() {
  let old = sample(InProgress, True)
  identity_preserved(old, StageDatum { ..old, state: Completed })
}

test t_identity_rejects_project_swap() {
  let old = sample(InProgress, True)
  !identity_preserved(old, StageDatum { ..old, project_ref: #"6f74726f" })
}

test t_identity_rejects_stage_swap() {
  let old = sample(InProgress, True)
  !identity_preserved(old, StageDatum { ..old, stage_ref: #"6f74726f" })
}

test t_identity_rejects_sequence_swap() {
  let old = sample(InProgress, True)
  !identity_preserved(old, StageDatum { ..old, sequence_order: 2 })
}

test t_identity_rejects_criticality_swap() {
  let old = sample(InProgress, True)
  !identity_preserved(old, StageDatum { ..old, validation_critical: False })
}

test t_critical_needs_a_full_commitment() {
  and {
    completion_evidence_ok(True, root),
    !completion_evidence_ok(True, ""),
    !completion_evidence_ok(True, #"1111"),
  }
}

test t_non_critical_completes_without_evidence() {
  completion_evidence_ok(False, "")
}

test t_evolution_completes_critical_with_evidence() {
  let old = sample(InProgress, True)
  let new =
    StageDatum { ..old, state: Completed, evidence_root: root, completed_at: 5 }
  valid_datum_evolution(
    old,
    new,
    Completed,
    Some(Completion { evidence_root: root, now: 5 }),
  )
}

test t_evolution_rejects_critical_without_evidence() {
  let old = sample(InProgress, True)
  let new = StageDatum { ..old, state: Completed, completed_at: 5 }
  !valid_datum_evolution(
    old,
    new,
    Completed,
    Some(Completion { evidence_root: "", now: 5 }),
  )
}

test t_evolution_rejects_completion_without_payload() {
  let old = sample(InProgress, False)
  let new = StageDatum { ..old, state: Completed }
  !valid_datum_evolution(old, new, Completed, None)
}

test t_evolution_rejects_payload_on_non_completion() {
  let old = sample(InProgress, False)
  let new = StageDatum { ..old, state: Observed }
  !valid_datum_evolution(
    old,
    new,
    Observed,
    Some(Completion { evidence_root: root, now: 5 }),
  )
}

test t_evolution_rejects_datum_state_mismatch() {
  let old = sample(Pending, False)
  let new = StageDatum { ..old, state: Observed }
  !valid_datum_evolution(old, new, InProgress, None)
}

test t_evolution_rejects_evidence_rewrite_on_flag() {
  let old =
    StageDatum { ..sample(InProgress, True), evidence_root: #"2222222222" }
  let new = StageDatum { ..old, state: Observed, evidence_root: root }
  !valid_datum_evolution(old, new, Observed, None)
}

test t_evolution_rejects_completed_at_rewrite_on_flag() {
  let old = sample(InProgress, False)
  let new = StageDatum { ..old, state: Observed, completed_at: 9 }
  !valid_datum_evolution(old, new, Observed, None)
}

test t_evolution_rejects_zero_timestamp() {
  let old = sample(InProgress, False)
  let new = StageDatum { ..old, state: Completed }
  !valid_datum_evolution(
    old,
    new,
    Completed,
    Some(Completion { evidence_root: "", now: 0 }),
  )
}

// El mutation testing de SPEC-017 encontró que `t_evolution_rejects_payload_on_non_completion`
// (arriba) no aísla `to == Completed` en el `and` del completion: ahí el `new.evidence_root`
// difiere del que declara el redeemer, así que lo agarra esa línea, no esta. Acá el resto del
// payload coincide exactamente con lo que declara el `Completion`, para que solo `to == Completed`
// pueda estar frenando la transición.
test t_evolution_rejects_completion_payload_matching_a_non_completing_transition() {
  let old = sample(InProgress, False)
  let new =
    StageDatum { ..old, state: Observed, evidence_root: root, completed_at: 5 }
  !valid_datum_evolution(
    old,
    new,
    Observed,
    Some(Completion { evidence_root: root, now: 5 }),
  )
}

// El `evidence_root` que declara el `Completion` del redeemer tiene que ser el
// mismo que efectivamente queda escrito en el datum nuevo — si no, un stage
// crítico podría completar con un root de 32 bytes plausible en el redeemer
// (pasa `completion_evidence_ok`) mientras el datum persistido queda vacío.
test t_evolution_rejects_evidence_root_mismatch_between_redeemer_and_datum() {
  let old = sample(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 5 }
  !valid_datum_evolution(
    old,
    new,
    Completed,
    Some(Completion { evidence_root: root, now: 5 }),
  )
}

// El `completed_at` que queda en el datum tiene que ser el `now` que declara
// el redeemer — el chequeo de ventana de validez en stage.ak valida ese `now`,
// no `completed_at` directamente. Sin esta regla, el datum podría persistir
// una fecha nunca verificada contra la ventana: exactamente lo que la
// garantía anti-backdating del archivo dice sostener.
test t_evolution_rejects_completed_at_mismatch_between_redeemer_and_now() {
  let old = sample(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 999 }
  !valid_datum_evolution(
    old,
    new,
    Completed,
    Some(Completion { evidence_root: "", now: 5 }),
  )
}

test t_evolution_rejects_leaving_terminal() {
  let old =
    StageDatum {
      ..sample(Completed, True),
      evidence_root: root,
      completed_at: 5,
    }
  let new = StageDatum { ..old, state: Observed }
  !valid_datum_evolution(old, new, Observed, None)
}

// ── SPEC-306: dos propiedades sobre `valid_datum_evolution` ──────────────
//
// Los 9 tests de arriba son sobre valores fijos, como el resto del archivo.
// `valid_datum_evolution` es el único lugar con espacio de entrada ancho de
// verdad (estado × estado × `Option<Completion>` × datum arbitrario) — en el
// resto del archivo un property test no agregaría nada, porque la tabla de
// transiciones ya está probada exhaustivamente (los 16 pares de 4×4).
//
// Las propiedades no reemplazan los tests puntuales: son la red que agarra
// una regresión que ningún valor fijo ejercita.

/// Genera un `ByteArray` de largo variado a propósito, incluidos 0 y 32
/// (`commitment_length`) — si el generador solo produjera datums bien
/// formados, la propiedad no probaría nada.
fn any_ref() -> Fuzzer<ByteArray> {
  fuzz.either(
    fuzz.constant(""),
    fuzz.either(fuzz.constant(root), fuzz.bytearray()),
  )
}

fn any_state() -> Fuzzer<StageState> {
  fuzz.either(
    fuzz.constant(Pending),
    fuzz.either(
      fuzz.constant(InProgress),
      fuzz.either(fuzz.constant(Observed), fuzz.constant(Completed)),
    ),
  )
}

fn any_non_completed_state() -> Fuzzer<StageState> {
  fuzz.either(
    fuzz.constant(Pending),
    fuzz.either(fuzz.constant(InProgress), fuzz.constant(Observed)),
  )
}

fn any_datum() -> Fuzzer<StageDatum> {
  let project_ref <- fuzz.and_then(any_ref())
  let stage_ref <- fuzz.and_then(any_ref())
  let sequence_order <- fuzz.and_then(fuzz.int())
  let validation_critical <- fuzz.and_then(fuzz.bool())
  let state <- fuzz.and_then(any_state())
  let evidence_root <- fuzz.and_then(any_ref())
  fuzz.map(
    fuzz.int(),
    fn(completed_at) {
      StageDatum {
        project_ref,
        stage_ref,
        sequence_order,
        validation_critical,
        state,
        evidence_root,
        completed_at,
        policy: sample_policy(),
      }
    },
  )
}

fn any_completion() -> Fuzzer<Option<Completion>> {
  let completion_fuzzer = {
    let evidence_root <- fuzz.and_then(any_ref())
    fuzz.map(fuzz.int(), fn(now) { Completion { evidence_root, now } })
  }
  fuzz.option(completion_fuzzer)
}

/// `old` arbitrario; `new` conserva la identidad (única forma legal) y su
/// estado pasa a `to`, que se restringe a los tres no-terminales — es
/// justamente el caso que la propiedad quiere ejercitar. `evidence_root` y
/// `completed_at` de `new` a veces se conservan y a veces no (moneda al
/// aire), para que la rama interesante de la propiedad —la que exige que se
/// hayan conservado— se dispare con frecuencia y no solo por casualidad.
fn prop_preserves_evidence_fixture() -> Fuzzer<
  (StageDatum, StageState, ByteArray, Int),
> {
  let old <- fuzz.and_then(any_datum())
  let to <- fuzz.and_then(any_non_completed_state())
  let keep_root <- fuzz.and_then(fuzz.bool())
  let random_root <- fuzz.and_then(any_ref())
  let keep_completed_at <- fuzz.and_then(fuzz.bool())
  fuzz.map(
    fuzz.int(),
    fn(random_completed_at) {
      let new_evidence_root =
        if keep_root {
          old.evidence_root
        } else {
          random_root
        }
      let new_completed_at =
        if keep_completed_at {
          old.completed_at
        } else {
          random_completed_at
        }
      (old, to, new_evidence_root, new_completed_at)
    },
  )
}

/// **Propiedad 1**: si la transición no va a `Completed`, `evidence_root` y
/// `completed_at` no cambian — para cualquier datum de entrada. Es la
/// invariante que sostiene que la evidencia no se reescribe por el costado;
/// hoy la cubren dos tests puntuales de arriba, sobre un datum cada uno.
test prop_non_completing_evolution_preserves_evidence(
  (old, to, new_evidence_root, new_completed_at) via prop_preserves_evidence_fixture(),
) {
  let new =
    StageDatum {
      ..old,
      state: to,
      evidence_root: new_evidence_root,
      completed_at: new_completed_at,
    }
  if valid_datum_evolution(old, new, to, None) {
    and {
      new_evidence_root == old.evidence_root,
      new_completed_at == old.completed_at,
    }
  } else {
    True
  }
}

fn prop_respects_transition_table_fixture() -> Fuzzer<
  (StageDatum, StageDatum, StageState, Option<Completion>),
> {
  let old <- fuzz.and_then(any_datum())
  let new <- fuzz.and_then(any_datum())
  let to <- fuzz.and_then(any_state())
  fuzz.map(any_completion(), fn(completion) { (old, new, to, completion) })
}

/// **Propiedad 2**: `valid_datum_evolution` nunca acepta una transición que
/// `valid_transition` rechaza — la tabla no se puede eludir por la puerta del
/// datum. Completamente arbitraria de los cuatro lados a propósito: es la
/// barata, la que se agrega "si la primera resulta barata".
test prop_evolution_never_bypasses_the_transition_table(
  (old, new, to, completion) via prop_respects_transition_table_fixture(),
) {
  if valid_datum_evolution(old, new, to, completion) {
    valid_transition(old.state, to)
  } else {
    True
  }
}

// ── Tests: reglas del nacimiento del hilo ────────────────────────────────

test t_initial_datum_ok() {
  valid_initial_datum(sample(Pending, True))
}

test t_initial_rejects_non_pending_state() {
  and {
    !valid_initial_datum(sample(InProgress, True)),
    !valid_initial_datum(sample(Observed, True)),
    !valid_initial_datum(sample(Completed, True)),
  }
}

test t_initial_rejects_preloaded_evidence() {
  !valid_initial_datum(
    StageDatum { ..sample(Pending, True), evidence_root: root },
  )
}

test t_initial_rejects_preloaded_timestamp() {
  !valid_initial_datum(StageDatum { ..sample(Pending, True), completed_at: 1 })
}

test t_initial_rejects_non_positive_sequence() {
  !valid_initial_datum(
    StageDatum { ..sample(Pending, True), sequence_order: 0 },
  )
}

test t_initial_rejects_empty_refs() {
  and {
    !valid_initial_datum(StageDatum { ..sample(Pending, True), stage_ref: "" }),
    !valid_initial_datum(
      StageDatum { ..sample(Pending, True), project_ref: "" },
    ),
  }
}

test t_initial_rejects_ref_longer_than_an_asset_name() {
  let too_long =
    #"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20"
  !valid_initial_datum(
    StageDatum { ..sample(Pending, True), stage_ref: too_long },
  )
}

// ── Tests: la política del stage (D-112) ─────────────────────────────────

test t_signer_set_ok() {
  valid_signer_set(SignerSet { keys: [key_a, key_b], threshold: 2 })
}

test t_signer_set_rejects_zero_threshold() {
  !valid_signer_set(SignerSet { keys: [key_a], threshold: 0 })
}

test t_signer_set_rejects_threshold_above_keys() {
  !valid_signer_set(SignerSet { keys: [key_a], threshold: 2 })
}

test t_signer_set_rejects_no_keys() {
  !valid_signer_set(SignerSet { keys: [], threshold: 1 })
}

test t_signer_set_rejects_short_key() {
  !valid_signer_set(
    SignerSet {
      keys: [#"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
      threshold: 1,
    },
  )
}

test t_signer_set_rejects_repeated_key() {
  !valid_signer_set(SignerSet { keys: [key_a, key_a], threshold: 2 })
}

test t_policy_ok() {
  valid_policy(sample_policy())
}

test t_policy_accepts_full_weight_and_no_deadline() {
  valid_policy(
    StagePolicy { ..sample_policy(), weight_bps: 10_000, deadline: 0 },
  )
}

test t_policy_rejects_invalid_start() {
  !valid_policy(
    StagePolicy {
      ..sample_policy(),
      start: SignerSet { keys: [key_a], threshold: 0 },
    },
  )
}

test t_policy_rejects_invalid_review() {
  !valid_policy(
    StagePolicy {
      ..sample_policy(),
      review: SignerSet { keys: [key_b], threshold: 0 },
    },
  )
}

test t_policy_rejects_invalid_fallback() {
  !valid_policy(
    StagePolicy {
      ..sample_policy(),
      fallback: SignerSet { keys: [key_c], threshold: 0 },
    },
  )
}

test t_policy_rejects_negative_deadline() {
  !valid_policy(StagePolicy { ..sample_policy(), deadline: -1 })
}

test t_policy_rejects_zero_weight() {
  !valid_policy(StagePolicy { ..sample_policy(), weight_bps: 0 })
}

test t_policy_rejects_weight_above_total() {
  !valid_policy(StagePolicy { ..sample_policy(), weight_bps: 10_001 })
}

test t_initial_datum_rejects_invalid_policy() {
  let d = sample(Pending, True)
  !valid_initial_datum(
    StageDatum { ..d, policy: StagePolicy { ..d.policy, weight_bps: 0 } },
  )
}

test t_identity_rejects_policy_rewrite() {
  let old = sample(InProgress, True)
  !identity_preserved(
    old,
    StageDatum { ..old, policy: StagePolicy { ..old.policy, weight_bps: 2000 } },
  )
}

test t_signed_by_threshold_not_reached() {
  !signed_by(SignerSet { keys: [key_a, key_b], threshold: 2 }, [key_a])
}

test t_signed_by_threshold_reached() {
  signed_by(SignerSet { keys: [key_a, key_b], threshold: 2 }, [key_b, key_a])
}

test t_signed_by_ignores_keys_outside_the_set() {
  !signed_by(one_of(key_a), [key_b, key_c])
}

test t_deadline_passed_after() {
  deadline_passed(1000, 1001)
}

test t_deadline_not_passed_at_the_deadline() {
  !deadline_passed(1000, 1000)
}

test t_deadline_zero_never_passes() {
  !deadline_passed(0, 1_000_000)
}

test t_start_signs_to_in_progress() {
  authorized(sample_policy(), InProgress, [key_a], False)
}

test t_review_cannot_start() {
  !authorized(sample_policy(), InProgress, [key_b], False)
}

test t_review_signs_to_completed() {
  authorized(sample_policy(), Completed, [key_b], False)
}

test t_review_signs_to_observed() {
  authorized(sample_policy(), Observed, [key_b], False)
}

test t_start_cannot_review() {
  !authorized(sample_policy(), Completed, [key_a], False)
}

test t_fallback_alone_before_deadline() {
  !authorized(sample_policy(), Completed, [key_c], False)
}

test t_fallback_reviews_after_deadline() {
  authorized(sample_policy(), Completed, [key_c], True)
}

test t_fallback_starts_after_deadline() {
  authorized(sample_policy(), InProgress, [key_c], True)
}

test t_nobody_after_deadline() {
  !authorized(sample_policy(), Completed, [], True)
}

// ── El valor dorado del datum ────────────────────────────────────────────
//
// El CBOR de este datum es el contrato binario con `packages/cardano`: si el
// códec de TypeScript produce otra cosa, la transacción se firma, se paga y el
// validador la rechaza con un mensaje inútil. Por eso el valor se fija de los
// dos lados —acá y en `packages/cardano/src/codec.test.ts`— sobre EL MISMO
// datum. Cambiar un campo, su orden o el índice de un constructor rompe este
// test antes de romper una transacción.

test t_golden_datum_encoding() {
  let datum =
    StageDatum {
      project_ref: #"70726f6a656374",
      stage_ref: #"7374616765",
      sequence_order: 1,
      validation_critical: True,
      state: Pending,
      evidence_root: "",
      completed_at: 0,
      policy: StagePolicy {
        start: SignerSet { keys: [key_a], threshold: 1 },
        review: SignerSet { keys: [key_b], threshold: 1 },
        fallback: SignerSet { keys: [key_c], threshold: 1 },
        deadline: 0,
        weight_bps: 1000,
      },
    }
  cbor.serialise(datum) == #"d8799f4770726f6a65637445737461676501d87a80d879804000d8799fd8799f9f581caaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaff01ffd8799f9f581cbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbff01ffd8799f9f581cccccccccccccccccccccccccccccccccccccccccccccccccccccccccff01ff001903e8ffff"
}

// ── El valor dorado del redeemer ─────────────────────────────────────────
//
// Mismo motivo que el datum de arriba, mismo boundary: `packages/cardano`
// codifica `StageRedeemer`/`MintAction` a mano (`encodeAdvanceRedeemer`,
// `encodeInitRedeemer` en `codec.ts`) y los fija a estos mismos hex en
// `codec.test.ts`. Si el redeemer que arma el backend no serializa exacto a
// esto, la tx se firma, se paga y el validador la rechaza sin decir por qué.

test t_golden_redeemer_advance_without_completion() {
  cbor.serialise(Advance { to: InProgress, completion: None }) == #"d8799fd87a80d87a80ff"
}

test t_golden_redeemer_init() {
  cbor.serialise(Init) == #"d87980"
}

test t_golden_redeemer_advance_with_completion() {
  let completion = Completion { evidence_root: root, now: 5 }
  cbor.serialise(Advance { to: Completed, completion: Some(completion) }) == #"d8799fd87c80d8799fd8799f5820111111111111111111111111111111111111111111111111111111111111111105ffffff"
}
