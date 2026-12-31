//// Validador de la FSM de stages de obra (D-020, M1-D2 §3).
////
//// **No custodia ni transfiere valor** (D-021): el UTxO lleva un mínimo de ADA
//// que la transición conserva intacto. Lo que el validador protege es la
//// *secuencia*: cada transición gasta el UTxO anterior, así que el historial
//// queda encadenado y ni el operador puede reescribirlo después (D-008).
////
//// El `admin` —la wallet de servicio— firma todo, porque el whitepaper
//// §System Overview lo dice explícito: *"All blockchain interactions are
//// performed by operator-controlled backend services"*. **Sobre esa firma**,
//// cada stage lleva en el datum su política (D-112): qué conjunto M-de-N firma
//// arrancar y qué conjunto firma juzgar, y desde qué plazo alcanza un conjunto
//// de respaldo. En el piloto, los tres conjuntos son `[admin]`.
////
//// **El hilo se identifica por su thread token**, no por la dirección: todos
//// los stages viven en la misma dirección de script, así que sin el NFT nada
//// ataría *cuál* UTxO es el stage. `mint` acuña exactamente uno por stage, con
//// el `stage_ref` como asset name, y `spend` exige que viaje en el output de
//// continuación. No hay burn: el hilo es append-only (D-057).

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval.{Finite}
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/script_context.{ScriptContext, Withdrawing}
use cardano/transaction.{
  Datum, InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
  ValidityRange, find_input,
}
use propnexus/fsm.{
  Advance, Completed, Completion, InProgress, Init, MintAction, Observed,
  Pending, SignerSet, StageDatum, StagePolicy, StageRedeemer, StageState,
  authorized, deadline_passed, valid_datum_evolution, valid_initial_datum,
}

fn at_address(outputs: List<Output>, address: Address) -> List<Output> {
  list.filter(outputs, fn(output) { output.address == address })
}

/// Outputs de este script que llevan el thread token del stage. Que haya
/// exactamente uno es lo que impide partir o fusionar hilos.
fn carrying_thread(
  outputs: List<Output>,
  policy: PolicyId,
  stage_ref: ByteArray,
) -> List<Output> {
  list.filter(
    outputs,
    fn(output) {
      and {
        output.address.payment_credential == Script(policy),
        assets.quantity_of(output.value, policy, stage_ref) == 1,
      }
    },
  )
}

fn inputs_at_address(inputs: List<Input>, address: Address) -> Int {
  inputs
    |> list.filter(fn(input) { input.output.address == address })
    |> list.length
}

/// El timestamp que se escribe en el datum tiene que caer dentro de la ventana
/// de validez declarada por la transacción, con **las dos puntas finitas**: sin
/// eso, `completed_at` sería un número que el operador elige libremente y la
/// afirmación "se registró en este momento" no se sostendría.
fn within_validity_range(range: ValidityRange, now: Int) -> Bool {
  expect Finite(lower) = range.lower_bound.bound_type
  expect Finite(upper) = range.upper_bound.bound_type
  and {
    now >= lower,
    now <= upper,
  }
}

/// El plazo del stage venció si la transacción no puede entrar a un bloque
/// antes de pasarlo: lo dice la cota **inferior** de su ventana, que el ledger
/// hace cumplir. Sin cota inferior, no hay forma de probarlo.
fn after_deadline(range: ValidityRange, deadline: Int) -> Bool {
  when range.lower_bound.bound_type is {
    Finite(earliest) -> deadline_passed(deadline, earliest)
    _ -> False
  }
}

validator stage(admin: VerificationKeyHash) {
  spend(
    datum: Option<StageDatum>,
    redeemer: StageRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(old_datum) = datum
    expect Some(own_input) = find_input(tx.inputs, own_ref)
    let own_address = own_input.output.address
    expect Script(own_policy) = own_address.payment_credential

    // El UTxO que se gasta tiene que ser el hilo de este stage, no cualquier
    // UTxO que alguien haya dejado en la dirección del script.
    expect
      assets.quantity_of(
        own_input.output.value,
        own_policy,
        old_datum.stage_ref,
      ) == 1

    // Un input del script y un output al script por transacción: sin esto,
    // dos hilos podrían fusionarse o partirse en la misma tx.
    expect inputs_at_address(tx.inputs, own_address) == 1
    expect [continuing_output] = at_address(tx.outputs, own_address)

    // …y el output de continuación tiene que seguir llevando el token.
    expect [_] = carrying_thread(tx.outputs, own_policy, old_datum.stage_ref)

    // Solo el operador mueve el hilo.
    expect list.has(tx.extra_signatories, admin)

    expect InlineDatum(raw_new_datum) = continuing_output.datum
    expect new_datum: StageDatum = raw_new_datum

    let Advance { to, completion } = redeemer

    // El valor bloqueado no se toca (D-021). **Y también sostiene la retención
    // del thread token** (SPEC-303): `carrying_thread` de arriba filtra por
    // payment credential, no por dirección completa, así que sola solo dice
    // "exactamente un output del script lleva el token" — no que sea ESTE
    // output de continuación. Como `own_input` ya está verificado con 1
    // unidad, esta igualdad fuerza al continuing_output a llevarla (si no la
    // llevara, `carrying_thread` encontraría dos). Relajar esta línea —por
    // ejemplo, para permitir un top-up de min-ADA— degrada esa garantía a
    // "algún output del script lo tiene" en silencio, y exige fortalecer
    // `carrying_thread` para comparar la dirección completa en el mismo
    // commit.
    expect continuing_output.value == own_input.output.value

    // La ventana de tiempo solo aplica cuando se escribe un timestamp.
    let time_ok =
      when completion is {
        Some(Completion { now, .. }) ->
          within_validity_range(tx.validity_range, now)
        None -> True
      }

    // Las firmas que pide la política del stage, además de la del admin.
    let signers_ok =
      authorized(
        old_datum.policy,
        to,
        tx.extra_signatories,
        after_deadline(tx.validity_range, old_datum.policy.deadline),
      )

    and {
      valid_datum_evolution(old_datum, new_datum, to, completion),
      time_ok,
      signers_ok,
    }
  }

  /// Nacimiento del hilo: acuña **un** thread token cuyo asset name es el
  /// `stage_ref`, y lo deja en el script con un datum inicial legítimo.
  mint(action: MintAction, policy_id: PolicyId, tx: Transaction) {
    expect list.has(tx.extra_signatories, admin)

    let Init = action

    // Exactamente un token, exactamente una unidad: sin esto se podrían
    // acuñar dos hilos para el mismo stage en la misma transacción.
    expect [Pair(asset_name, 1)] =
      dict.to_pairs(assets.tokens(tx.mint, policy_id))

    expect [thread_output] = carrying_thread(tx.outputs, policy_id, asset_name)
    expect InlineDatum(raw_datum) = thread_output.datum
    expect initial_datum: StageDatum = raw_datum

    and {
      initial_datum.stage_ref == asset_name,
      valid_initial_datum(initial_datum),
    }
  }

  else(_) {
    fail
  }
}

// ── Tests ────────────────────────────────────────────────────────────────
//
// Un test por punto de rechazo del validador, más los cuatro caminos felices
// (las cuatro transiciones válidas de D-020). Los negativos van marcados
// `fail` porque los `expect` abortan en vez de devolver False.

const admin_key: VerificationKeyHash =
  #"00000000000000000000000000000000000000000000000000000000"

const other_key: VerificationKeyHash =
  #"11111111111111111111111111111111111111111111111111111111"

const script_hash: ByteArray =
  #"22222222222222222222222222222222222222222222222222222222"

const root: ByteArray =
  #"1111111111111111111111111111111111111111111111111111111111111111"

const own_ref: OutputReference =
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: 0,
  }

fn script_address() -> Address {
  address.from_script(script_hash)
}

fn wallet_address() -> Address {
  address.from_verification_key(other_key)
}

/// La política del piloto: los tres conjuntos son el admin, sin plazo.
fn pilot_policy() -> StagePolicy {
  let only_admin = SignerSet { keys: [admin_key], threshold: 1 }
  StagePolicy {
    start: only_admin,
    review: only_admin,
    fallback: only_admin,
    deadline: 0,
    weight_bps: 1000,
  }
}

fn datum_at(state: StageState, critical: Bool) -> StageDatum {
  StageDatum {
    project_ref: #"70726f6a656374",
    stage_ref,
    sequence_order: 1,
    validation_critical: critical,
    state,
    evidence_root: "",
    completed_at: 0,
    policy: pilot_policy(),
  }
}

const stage_ref: ByteArray = #"7374616765"

/// El valor del hilo: el mínimo de ADA más el thread token del stage.
fn locked_value() -> assets.Value {
  assets.from_lovelace(2_000_000)
    |> assets.add(script_hash, stage_ref, 1)
}

fn script_input(d: StageDatum) -> Input {
  Input {
    output_reference: own_ref,
    output: Output {
      address: script_address(),
      value: locked_value(),
      datum: InlineDatum(d),
      reference_script: None,
    },
  }
}

fn script_output_with(datum: Datum, value: assets.Value) -> Output {
  Output { address: script_address(), value, datum, reference_script: None }
}

fn tx(
  inputs: List<Input>,
  outputs: List<Output>,
  signatories: List<VerificationKeyHash>,
  now: Int,
) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs,
    outputs,
    extra_signatories: signatories,
    validity_range: interval.between(now - 1, now + 1),
  }
}

/// Transacción canónica: un input del script, un output al script con el datum
/// nuevo, firmada por el admin, con ventana de validez alrededor de `now`.
fn transition_tx(old: StageDatum, new: StageDatum, now: Int) -> Transaction {
  tx(
    [script_input(old)],
    [script_output_with(InlineDatum(new), locked_value())],
    [admin_key],
    now,
  )
}

// ── Caminos felices: las cuatro transiciones de D-020 ────────────────────

test spend_starts_a_stage() {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_flags_a_stage() {
  let old = datum_at(InProgress, True)
  let new = StageDatum { ..old, state: Observed }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: Observed, completion: None },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_resumes_after_remediation() {
  let old = datum_at(Observed, True)
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_completes_a_critical_stage_with_evidence() {
  let old = datum_at(InProgress, True)
  let new =
    StageDatum {
      ..old,
      state: Completed,
      evidence_root: root,
      completed_at: 100,
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: root, now: 100 }),
    },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_completes_a_non_critical_stage_without_evidence() {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    transition_tx(old, new, 100),
  )
}

// ── Puntos de rechazo ────────────────────────────────────────────────────

// El mutation testing de SPEC-017 encontró que ningún test ejercita el filtro
// de `at_address` (línea 37) con un output *extra* en otra dirección: todos
// los tests de arriba usan exactamente un output. Si el filtro se neutraliza
// (acepta cualquier dirección), este output sin relación infla la lista a 2
// elementos y el camino feliz dejaría de aceptar.
test spend_accepts_an_unrelated_output_elsewhere() {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let elsewhere =
    Output {
      address: wallet_address(),
      value: assets.from_lovelace(500_000),
      datum: NoDatum,
      reference_script: None,
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(InlineDatum(new), locked_value()), elsewhere],
      [admin_key],
      100,
    ),
  )
}

// Mismo problema que arriba pero del lado de los inputs (línea 60): ningún
// test mezcla el input del script con un input de wallet (el que en la red
// real paga el fee). Sin el filtro por dirección, `inputs_at_address`
// contaría los dos y el camino feliz dejaría de aceptar.
test spend_accepts_an_extra_wallet_input() {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let fee_input =
    Input {
      output_reference: OutputReference { ..own_ref, output_index: 9 },
      output: Output {
        address: wallet_address(),
        value: assets.from_lovelace(3_000_000),
        datum: NoDatum,
        reference_script: None,
      },
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old), fee_input],
      [script_output_with(InlineDatum(new), locked_value())],
      [admin_key],
      100,
    ),
  )
}

// Ningún test arma un `own_input` en una dirección que no sea de script — en
// la red real el ledger solo invoca `spend` para gastar un UTxO ya bloqueado
// por este script, pero el test arma la llamada directo y puede pasar
// cualquier cosa.
test spend_rejects_own_input_not_locked_by_a_script() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let input =
    Input {
      output_reference: own_ref,
      output: Output {
        address: wallet_address(),
        value: locked_value(),
        datum: InlineDatum(old),
        reference_script: None,
      },
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [input],
      [script_output_with(InlineDatum(new), locked_value())],
      [admin_key],
      100,
    ),
  )
}

// `spend_rejects_two_script_outputs` (más abajo) usa dos outputs idénticos,
// los dos con el token — y por eso lo agarra `carrying_thread` (línea 104),
// no la cardinalidad de `at_address` (línea 101). Este deja un segundo
// output en la dirección EXACTA del script pero sin el token: `carrying_
// thread` lo ignora (no matchea la cantidad), así que solo la cardinalidad
// de `at_address` puede estar rechazando la basura parada ahí.
test spend_rejects_a_second_output_at_the_exact_script_address() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let junk =
    Output {
      address: script_address(),
      value: assets.from_lovelace(1_000_000),
      datum: NoDatum,
      reference_script: None,
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(InlineDatum(new), locked_value()), junk],
      [admin_key],
      100,
    ),
  )
}

// El comentario de SPEC-303 en el `spend` (arriba) argumenta por qué
// `carrying_thread` filtrando solo por payment credential no alcanza a
// romper la garantía del hilo — pero lo argumenta, no lo prueba. Este test
// arma exactamente el ataque que describe: un segundo output con el MISMO
// payment credential del script pero un staking credential distinto,
// cargando otra unidad del mismo token (la unidad "donada" del mismo hueco
// de unicidad que documentan C-01/SPEC-301). `at_address` (línea 101) no lo
// ve —la dirección completa difiere— así que solo `carrying_thread` puede
// estar rechazándolo.
test spend_rejects_thread_split_across_a_staking_variant_of_the_script_address() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let variant_address =
    address.from_script(script_hash) |> address.with_delegation_key(other_key)
  let decoy =
    Output {
      address: variant_address,
      value: assets.from_lovelace(2_000_000)
        |> assets.add(script_hash, stage_ref, 1),
      datum: NoDatum,
      reference_script: None,
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(InlineDatum(new), locked_value()), decoy],
      [admin_key],
      100,
    ),
  )
}

// El cast a `StageDatum` del datum de continuación (línea 110) nunca fallaba
// en ningún test. `Init` es otro tipo definido en el mismo módulo —misma
// mecánica de `Data`, forma estructural distinta— y sirve para forzar el
// mismatch sin salir del código ya importado.
test spend_rejects_new_datum_of_the_wrong_type() fail {
  let old = datum_at(Pending, True)
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(InlineDatum(Init), locked_value())],
      [admin_key],
      100,
    ),
  )
}

// `spend_rejects_value_drain` (más abajo) drena el ADA soltando también el
// token, así que lo agarra `carrying_thread` (línea 104), no la igualdad de
// valor (línea 125). Este mantiene la unidad del token intacta y solo baja
// el ADA — la única forma de aislar la garantía de D-021 en esta línea.
test spend_rejects_ada_drain_while_keeping_the_token() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let drained =
    assets.from_lovelace(1_000_000) |> assets.add(script_hash, stage_ref, 1)
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(InlineDatum(new), drained)],
      [admin_key],
      100,
    ),
  )
}

test spend_rejects_missing_datum() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    None,
    Advance { to: InProgress, completion: None },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_rejects_unknown_own_ref() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    OutputReference { ..own_ref, output_index: 9 },
    transition_tx(old, new, 100),
  )
}

test spend_rejects_two_script_inputs() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let second =
    Input {
      ..script_input(old),
      output_reference: OutputReference { ..own_ref, output_index: 1 },
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old), second],
      [script_output_with(InlineDatum(new), locked_value())],
      [admin_key],
      100,
    ),
  )
}

test spend_rejects_two_script_outputs() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let out = script_output_with(InlineDatum(new), locked_value())
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx([script_input(old)], [out, out], [admin_key], 100),
  )
}

test spend_rejects_no_continuing_output() fail {
  let old = datum_at(Pending, True)
  let elsewhere =
    Output {
      address: wallet_address(),
      value: locked_value(),
      datum: NoDatum,
      reference_script: None,
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx([script_input(old)], [elsewhere], [admin_key], 100),
  )
}

test spend_rejects_missing_admin_signature() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(InlineDatum(new), locked_value())],
      [other_key],
      100,
    ),
  )
}

test spend_rejects_non_inline_datum() fail {
  let old = datum_at(Pending, True)
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(NoDatum, locked_value())],
      [admin_key],
      100,
    ),
  )
}

test spend_rejects_value_drain() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(InlineDatum(new), assets.from_lovelace(1_000_000))],
      [admin_key],
      100,
    ),
  )
}

test spend_rejects_invalid_transition() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: root, now: 100 }),
    },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_rejects_leaving_completed() fail {
  let old =
    StageDatum {
      ..datum_at(Completed, True),
      evidence_root: root,
      completed_at: 50,
    }
  let new = StageDatum { ..old, state: Observed }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: Observed, completion: None },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_rejects_identity_rewrite() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress, stage_ref: #"6f74726f" }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_rejects_criticality_downgrade() fail {
  let old = datum_at(InProgress, True)
  let new =
    StageDatum {
      ..old,
      state: Completed,
      validation_critical: False,
      completed_at: 100,
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_rejects_completing_critical_without_evidence() fail {
  let old = datum_at(InProgress, True)
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_rejects_datum_not_matching_redeemer() fail {
  let old = datum_at(InProgress, True)
  let new = StageDatum { ..old, state: Observed }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: Completed, completion: None },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_rejects_timestamp_outside_validity_range() fail {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 500 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 500 }),
    },
    own_ref,
    transition_tx(old, new, 100),
  )
}

test spend_rejects_open_ended_validity_range() fail {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      validity_range: interval.everything,
    },
  )
}

// ── Tests: boundary exacto de la ventana de validez ──────────────────────
//
// Todos los tests de arriba usan `now - 1`/`now + 1` de margen (ver `tx()`),
// así que nunca ejercitan el borde exacto: si `>=`/`<=` se degradara a
// `>`/`</`, ningún test anterior lo vería.

test spend_accepts_timestamp_at_lower_bound() {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      validity_range: interval.between(100, 110),
    },
  )
}

test spend_accepts_timestamp_at_upper_bound() {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      validity_range: interval.between(90, 100),
    },
  )
}

test spend_rejects_timestamp_one_below_lower_bound() fail {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 99 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 99 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 99),
      validity_range: interval.between(100, 110),
    },
  )
}

test spend_rejects_timestamp_one_above_upper_bound() fail {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 101 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 101 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 101),
      validity_range: interval.between(90, 100),
    },
  )
}

// `spend_rejects_open_ended_validity_range` usa las dos puntas infinitas a la
// vez, así que nunca aísla cuál de las dos frena la transacción: si una
// mutación acepta la punta inferior infinita, la superior (también infinita
// ahí) sigue abortando igual, y el test no lo nota. Este test deja la punta
// superior finita para que solo la inferior pueda estar rechazando.
test spend_rejects_missing_lower_bound() fail {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      validity_range: interval.before(110),
    },
  )
}

// Mismo argumento que el de arriba, ahora para la punta superior: la deja
// infinita con la inferior finita.
test spend_rejects_missing_upper_bound() fail {
  let old = datum_at(InProgress, False)
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      validity_range: interval.after(90),
    },
  )
}

// ── Tests: thread token en las transiciones ──────────────────────────────

test spend_rejects_utxo_without_thread_token() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let bare = assets.from_lovelace(2_000_000)
  let input =
    Input {
      ..script_input(old),
      output: Output {
        address: script_address(),
        value: bare,
        datum: InlineDatum(old),
        reference_script: None,
      },
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx([input], [script_output_with(InlineDatum(new), bare)], [admin_key], 100),
  )
}

test spend_rejects_thread_token_of_another_stage() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let impostor =
    assets.from_lovelace(2_000_000)
      |> assets.add(script_hash, #"6f74726f", 1)
  let input =
    Input {
      ..script_input(old),
      output: Output {
        address: script_address(),
        value: impostor,
        datum: InlineDatum(old),
        reference_script: None,
      },
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [input],
      [script_output_with(InlineDatum(new), impostor)],
      [admin_key],
      100,
    ),
  )
}

test spend_rejects_utxo_with_two_units_of_own_token() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let doubled =
    assets.from_lovelace(2_000_000)
      |> assets.add(script_hash, stage_ref, 2)
  let input =
    Input {
      ..script_input(old),
      output: Output {
        address: script_address(),
        value: doubled,
        datum: InlineDatum(old),
        reference_script: None,
      },
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [input],
      [script_output_with(InlineDatum(new), doubled)],
      [admin_key],
      100,
    ),
  )
}

// `spend_rejects_utxo_with_two_units_of_own_token` (arriba) no aísla la
// línea 91: la cantidad mal formada de `own_input` se transmite igual al
// `continuing_output` vía la igualdad de valor (línea 125), y ahí la agarra
// `carrying_thread` (línea 104) — el mutation testing de SPEC-017 lo
// confirmó como VIVO. Pero esa equivalencia solo vale si `carrying_thread`
// termina mirando al `continuing_output`, y no tiene por qué: filtra TODOS
// los outputs por payment credential + cantidad==1, sin importar cuál. Un
// decoy en una dirección con el mismo payment credential (mismo hueco de
// C-01/SPEC-301 que ya explota `spend_rejects_thread_split_across_a_
// staking_variant_of_the_script_address`) puede absorber ese único match en
// lugar del `continuing_output`, sin que la cantidad mal formada de
// `own_input` importe. Sin la línea 91, este ataque validaría.
test spend_rejects_own_input_with_two_units_when_a_decoy_absorbs_carrying_thread() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  let doubled =
    assets.from_lovelace(2_000_000)
      |> assets.add(script_hash, stage_ref, 2)
  let input =
    Input {
      ..script_input(old),
      output: Output {
        address: script_address(),
        value: doubled,
        datum: InlineDatum(old),
        reference_script: None,
      },
    }
  let variant_address =
    address.from_script(script_hash) |> address.with_delegation_key(other_key)
  let decoy =
    Output {
      address: variant_address,
      value: assets.from_lovelace(2_000_000)
        |> assets.add(script_hash, stage_ref, 1),
      datum: NoDatum,
      reference_script: None,
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [input],
      [script_output_with(InlineDatum(new), doubled), decoy],
      [admin_key],
      100,
    ),
  )
}

test spend_rejects_dropping_the_thread_token() fail {
  let old = datum_at(Pending, True)
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    tx(
      [script_input(old)],
      [script_output_with(InlineDatum(new), assets.from_lovelace(2_000_000))],
      [admin_key],
      100,
    ),
  )
}

// ── Tests: la política del stage (D-112) ─────────────────────────────────
//
// El admin firma siempre; la política pide firmas **además** de la suya. Acá
// `start` = 2-de-2 {A, B}, `review` = {B}, `fallback` = {C} y el plazo vence
// en 1000, para que ninguna firma pueda pasar por la de otro conjunto.

const key_a: VerificationKeyHash =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const key_b: VerificationKeyHash =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const key_c: VerificationKeyHash =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

fn configured_policy() -> StagePolicy {
  StagePolicy {
    start: SignerSet { keys: [key_a, key_b], threshold: 2 },
    review: SignerSet { keys: [key_b], threshold: 1 },
    fallback: SignerSet { keys: [key_c], threshold: 1 },
    deadline: 1000,
    weight_bps: 2500,
  }
}

/// Arrancar un stage con la política configurada, firmado por `signers` y
/// con la ventana `[lower, 5000]`.
fn start_with(signers: List<VerificationKeyHash>, lower: Int) -> Bool {
  let old =
    StageDatum { ..datum_at(Pending, True), policy: configured_policy() }
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      extra_signatories: signers,
      validity_range: interval.between(lower, 5000),
    },
  )
}

test spend_accepts_the_start_threshold() {
  start_with([admin_key, key_a, key_b], 100)
}

test spend_rejects_the_start_threshold_not_reached() fail {
  start_with([admin_key, key_a], 100)
}

test spend_rejects_review_signers_starting() fail {
  start_with([admin_key, key_b], 100)
}

test spend_rejects_the_policy_signers_without_admin() fail {
  start_with([key_a, key_b], 100)
}

test spend_accepts_review_signers_completing() {
  let old =
    StageDatum { ..datum_at(InProgress, False), policy: configured_policy() }
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      extra_signatories: [admin_key, key_b],
    },
  )
}

test spend_rejects_start_signers_completing() fail {
  let old =
    StageDatum { ..datum_at(InProgress, False), policy: configured_policy() }
  let new = StageDatum { ..old, state: Completed, completed_at: 100 }
  stage.spend(
    admin_key,
    Some(old),
    Advance {
      to: Completed,
      completion: Some(Completion { evidence_root: "", now: 100 }),
    },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      extra_signatories: [admin_key, key_a],
    },
  )
}

test spend_accepts_fallback_after_the_deadline() {
  start_with([admin_key, key_c], 1001)
}

test spend_rejects_fallback_at_the_deadline() fail {
  start_with([admin_key, key_c], 1000)
}

test spend_rejects_fallback_before_the_deadline() fail {
  start_with([admin_key, key_c], 999)
}

test spend_rejects_fallback_without_a_lower_bound() fail {
  let old =
    StageDatum { ..datum_at(Pending, True), policy: configured_policy() }
  let new = StageDatum { ..old, state: InProgress }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      extra_signatories: [admin_key, key_c],
      validity_range: interval.before(5000),
    },
  )
}

test spend_rejects_a_policy_rewrite() fail {
  let old =
    StageDatum { ..datum_at(Pending, True), policy: configured_policy() }
  let new =
    StageDatum {
      ..old,
      state: InProgress,
      policy: StagePolicy { ..configured_policy(), deadline: 0 },
    }
  stage.spend(
    admin_key,
    Some(old),
    Advance { to: InProgress, completion: None },
    own_ref,
    Transaction {
      ..transition_tx(old, new, 100),
      extra_signatories: [admin_key, key_a, key_b],
    },
  )
}

// ── Tests: nacimiento del hilo (mint) ────────────────────────────────────

fn mint_tx(minted: assets.Value, outputs: List<Output>) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    mint: minted,
    outputs,
    extra_signatories: [admin_key],
  }
}

fn one_token() -> assets.Value {
  assets.from_asset(script_hash, stage_ref, 1)
}

test mint_creates_a_pending_thread() {
  let initial = datum_at(Pending, True)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      one_token(),
      [script_output_with(InlineDatum(initial), locked_value())],
    ),
  )
}

test mint_rejects_missing_admin_signature() fail {
  let initial = datum_at(Pending, True)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    Transaction {
      ..mint_tx(
        one_token(),
        [script_output_with(InlineDatum(initial), locked_value())],
      ),
      extra_signatories: [other_key],
    },
  )
}

test mint_rejects_two_units_of_the_thread() fail {
  let initial = datum_at(Pending, True)
  let two =
    assets.from_lovelace(2_000_000)
      |> assets.add(script_hash, stage_ref, 2)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      assets.from_asset(script_hash, stage_ref, 2),
      [script_output_with(InlineDatum(initial), two)],
    ),
  )
}

test mint_rejects_two_threads_in_one_tx() fail {
  let initial = datum_at(Pending, True)
  let minted =
    one_token()
      |> assets.add(script_hash, #"6f74726f", 1)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(minted, [script_output_with(InlineDatum(initial), locked_value())]),
  )
}

test mint_rejects_token_not_locked_in_the_script() fail {
  let initial = datum_at(Pending, True)
  let elsewhere =
    Output {
      address: wallet_address(),
      value: locked_value(),
      datum: InlineDatum(initial),
      reference_script: None,
    }
  stage.mint(admin_key, Init, script_hash, mint_tx(one_token(), [elsewhere]))
}

test mint_rejects_asset_name_not_matching_stage_ref() fail {
  let initial = StageDatum { ..datum_at(Pending, True), stage_ref: #"6f74726f" }
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      one_token(),
      [script_output_with(InlineDatum(initial), locked_value())],
    ),
  )
}

test mint_rejects_starting_outside_pending() fail {
  let initial = datum_at(InProgress, True)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      one_token(),
      [script_output_with(InlineDatum(initial), locked_value())],
    ),
  )
}

test mint_rejects_preloaded_evidence() fail {
  let initial =
    StageDatum {
      ..datum_at(Pending, True),
      evidence_root: root,
      completed_at: 50,
    }
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      one_token(),
      [script_output_with(InlineDatum(initial), locked_value())],
    ),
  )
}

// En `spend`, la cantidad del token en `carrying_thread` (línea 52) está
// respaldada por la igualdad de valor con `own_input` — pero `mint` no tiene
// un `own_input` con qué comparar. Este es el gap real: un output que ya
// carga 2 unidades del token (una "donada" desde otra fuente, el mismo hueco
// de unicidad que documentan C-01/SPEC-301) mientras `tx.mint` solo declara
// +1 tiene que rechazarse igual.
test mint_rejects_output_holding_extra_units_of_the_token() fail {
  let initial = datum_at(Pending, True)
  let inflated = locked_value() |> assets.add(script_hash, stage_ref, 1)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(one_token(), [script_output_with(InlineDatum(initial), inflated)]),
  )
}

// `mint_rejects_two_threads_in_one_tx` (arriba) en realidad no mata esta
// mutación: el asset_name que `dict.to_pairs` extrae de dos pares no coincide
// con `initial_datum.stage_ref`, así que lo agarra la línea 158 (el mismatch),
// no la cardinalidad de línea 150. Este pone el mismo asset_name que gana el
// orden del dict en el datum, y lo deja también presente en el output, para
// que solo la cardinalidad —no encontrar 2 asset names, no la cantidad de
// cada uno— pueda estar rechazando.
test mint_rejects_two_asset_names_when_both_are_present_in_the_output() fail {
  let leading = #"6f74726f"
  let initial = StageDatum { ..datum_at(Pending, True), stage_ref: leading }
  let both =
    assets.from_lovelace(2_000_000)
      |> assets.add(script_hash, leading, 1)
      |> assets.add(script_hash, stage_ref, 1)
  let minted =
    assets.from_asset(script_hash, leading, 1)
      |> assets.add(script_hash, stage_ref, 1)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(minted, [script_output_with(InlineDatum(initial), both)]),
  )
}

// Análogo a `spend_rejects_a_second_output_at_the_exact_script_address`
// (línea 101), pero en `mint`, que no tiene la red de `own_input`/125 con qué
// comparar. Dos outputs en la dirección del script, cada uno con 1 unidad del
// mismo asset (el mismo truco del token "donado" que `mint_rejects_output_
// holding_extra_units_of_the_token` no ejercita: ahí es un solo output con 2
// unidades, que `carrying_thread` descarta por cantidad, no por cardinalidad).
// Acá cada output pasa el filtro de cantidad individualmente, así que solo la
// cardinalidad —esperar exactamente uno— puede estar rechazando los dos.
test mint_rejects_two_outputs_each_carrying_one_unit() fail {
  let initial = datum_at(Pending, True)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      one_token(),
      [
        script_output_with(InlineDatum(initial), locked_value()),
        script_output_with(InlineDatum(initial), locked_value()),
      ],
    ),
  )
}

// El cast a `StageDatum` del datum inicial (línea 155) nunca fallaba en
// ningún test — análogo a `spend_rejects_new_datum_of_the_wrong_type` (línea
// 110), con `Init` como el mismo mecanismo `Data`, forma estructural
// distinta.
test mint_rejects_initial_datum_of_the_wrong_type() fail {
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      one_token(),
      [script_output_with(InlineDatum(Init), locked_value())],
    ),
  )
}

test mint_rejects_non_inline_datum() fail {
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(one_token(), [script_output_with(NoDatum, locked_value())]),
  )
}

// SPEC-302: "no hay burn" (D-008) se sostenía solo por consecuencia del
// patrón `[Pair(asset_name, 1)]`, que no matchea una cantidad negativa —
// nadie lo había escrito como regla. Un `-1` del propio asset name es lo más
// cerca que se puede pedir de un burn en el mismo purpose que crea el hilo.
test mint_rejects_a_burn() fail {
  let initial = datum_at(Pending, True)
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      assets.from_asset(script_hash, stage_ref, -1),
      [script_output_with(InlineDatum(initial), locked_value())],
    ),
  )
}

// ── Tests: el else genérico ──────────────────────────────────────────────
//
// `else(_) { fail }` es lo único que decide qué pasa con un purpose que no
// sea spend ni mint (withdraw, publish, vote, propose). Sin este test la
// garantía se sostenía solo por lectura de código.

test else_rejects_other_script_purposes() fail {
  stage.else(
    admin_key,
    ScriptContext {
      transaction: transaction.placeholder,
      redeemer: 0,
      info: Withdrawing(VerificationKey(other_key)),
    },
  )
}

test mint_rejects_an_invalid_policy() fail {
  let initial =
    StageDatum {
      ..datum_at(Pending, True),
      policy: StagePolicy { ..configured_policy(), weight_bps: 0 },
    }
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      one_token(),
      [script_output_with(InlineDatum(initial), locked_value())],
    ),
  )
}

test mint_creates_a_thread_with_a_configured_policy() {
  let initial =
    StageDatum { ..datum_at(Pending, True), policy: configured_policy() }
  stage.mint(
    admin_key,
    Init,
    script_hash,
    mint_tx(
      one_token(),
      [script_output_with(InlineDatum(initial), locked_value())],
    ),
  )
}
