# How we read six phrases of the SOM

> Milestone 3 evidence, cross-cutting. Six phrases of the Statement of Milestones describe something
> that this milestone first implemented **with a different shape than the words suggest**. This page
> says so directly, phrase by phrase, with the code and the test behind each one. The decision log,
> `DECISIONS.md`, is in Spanish; the IDs are cited so they can be checked.

## What changed after the Milestone 4 review

The first version of this page answered four of these phrases with a reading instead of a build:
configurable signers (§2), configurable percentages (§3), timeouts and fallback branches (§4) and
*"rejects unsigned evidence"* (§5). The Milestone 4 reviewer did not accept those readings, and they
are now **built** (D-112, which replaces D-089, D-092 and the progress rule of D-090/D-091):

- **A second validator version (v2)** carries a policy per stage in its datum: three signer sets
  with an M-of-N threshold, a deadline and a weight. New projects on Preprod use it since
  2026-12-04; on mainnet it is switched on as part of the Milestone 4 rollout. The pilot's stage
  threads keep the first version (v1), whose compiled blueprint stays frozen in the repository
  (`contracts/plutus-v1.json`); the platform reads and verifies both.
- **Every evidence upload carries a signature** made with the uploader's passkey, and the API
  rejects the upload when it is missing or does not verify.

§1 and §6 are unchanged: they were not part of the review.

## 1 · "Plutus V2 state machine"

| | |
|---|---|
| **What exists** | The validator is written in Aiken and compiled to **Plutus V3** (`contracts/plutus.json`, `"plutusVersion": "v3"`), the current Plutus version since the Chang hard fork. Nothing in the design needs V2 |
| **Where** | `contracts/validators/stage.ak`, `contracts/lib/propnexus/fsm.ak` |

## 2 · "Parameterized roles" and "configurable signers"

| | |
|---|---|
| **The SOM** | *"Smart-contract suite (Plutus V2 state machine) with parameterized roles"*; *"supports ≥8 stages with configurable signers/percentages"* |
| **What exists on-chain** | Each v2 stage thread carries a `StagePolicy` in its datum, fixed when the thread is minted and never changed afterwards: three signer sets, **`start`** (moving the stage to `InProgress`, first start or resume), **`review`** (moving it to `Observed` or `Completed`) and **`fallback`** (see §4). Each set is a list of verification-key hashes with a threshold, **M of N**. The validator checks the threshold against the transaction's required signers (`authorized` and `signed_by`, `contracts/lib/propnexus/fsm.ak`). It also rejects, at mint, a set with no keys, a repeated key (it would inflate the threshold), a key that is not 28 bytes, or a threshold of 0 or above the number of keys. **The platform's own key (`admin`) still signs every transaction**: the policy adds required signers, it does not replace the operator |
| **How it is configured** | When the project is created, through the API (`POST /api/v1/developer/projects`, field `stages`: one entry per stage, in order) or the MCP server, which exposes the same endpoint. A set that is not given defaults to the operator. No design deliverable shows a form for it, so there is none in the web app. Since 22 December 2026, the web app shows each stage's weight, deadline and required keys to the buyer, the certifier and the developer. A policy the operator could never move, not even through the fallback, is rejected with **400 `STAGE_POLICY_INVALID`**: the thread would be stuck forever |
| **What exists off-chain** | The roles, as before: the developer moves a stage to `InProgress`; only the certifier can move it to `Completed` or `Observed`; anything else is **403 `STAGE_TRANSITION_FORBIDDEN`**. The user who requested each transition is recorded in the append-only audit log |
| **What it does not do yet** | Collect signatures from other wallets. The platform signs only with the operator key; wallet connection (CIP-30) is the next step. In the pilot, the three sets of every stage are the operator alone, threshold 1 (D-112). A policy that names another key can therefore be moved only through the fallback, after its deadline (§4); the API checks this before recording the transition and refuses it until then (§4), so the record never moves ahead of what the chain can accept |
| **On Preprod** | Project created on 2026-12-09 with stage 1's `start` set to a key nobody holds: the stage could not start until its deadline, and then moved through the fallback (§4). The datum of that transaction, read from the chain, shows the three sets. Transaction IDs in §4. On 2026-12-22, project `Torre Contrato v2 (test)` was created on the hosted platform with its own signers: stage 2's `review` set lists two keys with threshold 1, minted in `e1de62fbf6b579ef7a0d56c69c11105fa487cf1d4e463bcd3b6a000dea70f8a2` |
| **Tests** | Validator: `t_signed_by_threshold_reached`, `t_signed_by_threshold_not_reached`, `t_signer_set_rejects_zero_threshold`, `t_signer_set_rejects_threshold_above_keys`, `t_identity_rejects_policy_rewrite` (`fsm.ak`); `spend_accepts_the_start_threshold`, `spend_rejects_the_start_threshold_not_reached`, `spend_rejects_review_signers_starting`, `spend_rejects_start_signers_completing`, `spend_rejects_the_policy_signers_without_admin`, `spend_rejects_a_policy_rewrite`, `mint_rejects_an_invalid_policy` (`contracts/validators/stage.ak`). 146 validator tests; every rejection point of the validator has a test that fails if the check is removed (74 mutants, 74 killed). API: `apps/api/test/politica-de-la-etapa.test.ts` (the `STAGE_POLICY_INVALID` cases), `apps/api/test/stage-transitions.test.ts` (*"403 al pedir Completed"*). Transaction building against the real v2 validator in Lucid's emulator: `packages/cardano/src/real.test.ts`, `describe("v2: el hilo con política (D-112)")` |
| **≥8 stages** | Met: the default catalog has 10 stages (`DEFAULT_STAGE_CATALOG`, `packages/shared/src/stage.ts`), each with its own on-chain thread (one thread token per stage). The validator has no upper limit |

## 3 · "Configurable percentages"

| | |
|---|---|
| **What exists** | Each stage has a **weight**, in basis points (`weight_bps`, 1 to 10,000; 10,000 = 100 %). It is stored with the stage (`Stage.weightBps`, migration `0020`) and, for v2 threads, written in the on-chain policy, where the validator rejects a weight of 0 or above 10,000 at mint |
| **Progress** | Project progress is **the sum of the weights of the `Completed` stages over 10,000** (`avanceDeEtapas`, `packages/shared/src/avance.ts`), computed the same way by the API (lists, metrics) and the web app. It replaces the earlier rule, completed stages over total stages |
| **How it is configured** | In the same `stages` field as the signers (§2). The weights of a project must add up to 10,000; the request schema rejects anything else (400). The validator cannot check that sum, because each stage is a separate UTxO and no transaction sees the others; we say so rather than imply otherwise. Without configuration, each stage takes the catalog's weight (10 stages × 1,000) |
| **On Preprod** | The project of §4 has weights 500, 2,500, 1,000 × 6, 500 and 500. With stage 2 completed, its progress is 25 %. `Torre Contrato v2 (test)` (§2) has the same weights, and a deadline for each stage |
| **Tests** | `packages/shared/src/avance.test.ts` (*"pondera por el peso de cada etapa, no por la cantidad"*), `apps/api/test/politica-de-la-etapa.test.ts` (weights stored and returned), validator: `t_policy_rejects_zero_weight`, `t_policy_rejects_weight_above_total`, `t_policy_accepts_full_weight_and_no_deadline` |

## 4 · "Timeouts" and "fallback branches"

| | |
|---|---|
| **The SOM** | *"state machine … with … timeouts, and fallback branches"* |
| **What exists on-chain** | Each v2 stage has a **`deadline`** (POSIX time in ms; 0 means none) and a **`fallback`** signer set. Once the deadline has passed, the fallback set's threshold is enough to start or review the stage, instead of the `start` or `review` set. The timeout changes **who may sign**, not the state: the lifecycle keeps its four states and its transitions, as in the Milestone 1 diagram |
| **How "the deadline has passed" is proven** | With the transaction's validity interval: the deadline has passed only if the interval's lower bound is finite and later than the deadline. The ledger rejects a transaction before its lower bound, so nobody can use the fallback early, not even the operator. A transaction with no lower bound never takes the fallback branch |
| **On Preprod** | Project created on 2026-12-09, stage 1 with `start` = a key nobody holds, `fallback` = the operator and a deadline 12 minutes later. Before the deadline the platform did not submit the transition (`POLICY_DEADLINE_NOT_REACHED`). After it, the operator moved the stage through the fallback: transaction **`c8e433767542dcbf31692812a7661b9ebfc732d68e339565fd792b955d422b1e`**, whose validity interval starts 91 s after the deadline and whose datum carries the policy (the foreign `start` key, the deadline, weight 500). Stage 1 was minted in `3fae6c5b337e2ab7388792a220fcdc92d2415b966cf7e00791e1b847095bb27c`. Repeated on the hosted platform on 2026-12-22, with stage 1 of `Torre Contrato v2 (test)` (minted in `fab735582c8abb5216eae091e4bec518b1556ee87f498ff08030027997d2f0b5`): before the deadline the API answered 409 and wrote nothing; after it, the fallback started the stage in **`f427328999116d9d4e284b95caab13921dfda4c2922b5cd96b6afde4d0f26cbd`**, whose validity interval starts 10 s after the deadline |
| **The API, since 2026-12-09** | Before writing a transition of a v2 stage, the API asks whether the operator can sign it now, with the same lower bound the transaction would carry. If only the fallback could and its deadline has not passed, the transition is refused with **409 `STAGE_POLICY_DEADLINE_NOT_REACHED`** and nothing is written: the stage keeps its state off-chain and on-chain. The Preprod run above predates this check: there the API accepted the early transition and its anchor stayed `Failed` until the deadline. Tests: `apps/api/test/politica-de-la-etapa.test.ts` (*"si arrancar lo firma otra clave y el plazo no venció: 409, sin escribir nada"*, *"vencido el plazo, el respaldo es el operador y la transición entra y se ancla"*), `packages/cardano/src/real.test.ts` (*"firmaElOperador mira la misma cota que la tx"*) |
| **The anchoring pipeline** | Its own fallback is unchanged: if anchoring fails, the off-chain record is kept and the anchor is stored as `Failed`; reconciliation on read and a daily job retry it. That is also what submitted the stage-1 transition above, once the deadline allowed it |
| **Tests** | Validator: `spend_accepts_fallback_after_the_deadline`, `spend_rejects_fallback_at_the_deadline`, `spend_rejects_fallback_before_the_deadline`, `spend_rejects_fallback_without_a_lower_bound` (`stage.ak`); `t_fallback_starts_after_deadline`, `t_fallback_reviews_after_deadline`, `t_fallback_alone_before_deadline`, `t_deadline_zero_never_passes`, `t_deadline_not_passed_at_the_deadline` (`fsm.ak`). Transaction building: `packages/cardano/src/real.test.ts` (*"vencido el plazo, el respaldo firma solo y el validador v2 lo acepta"*, *"con el respaldo en el operador pero el plazo sin vencer: POLICY_DEADLINE_NOT_REACHED"*). Pipeline: `apps/api/test/evidence-upload.test.ts`, `apps/api/test/reconcile.test.ts` |

## 5 · "Rejects unsigned evidence"

| | |
|---|---|
| **What is signed** | Every evidence upload. The person who uploads signs the batch with a **passkey** (WebAuthn) before sending it. The challenge is the SHA-256 of `propnexus/evidencia/v1`, the stage ID and the SHA-256 of each file of the request, in order (`mensajeDelLote`, `packages/shared/src/firma-de-evidencia.ts`, built the same way by the web app and the API). Binding the stage prevents reusing a signature on another stage |
| **What is rejected** | An upload without a signature, or with one that does not verify against a passkey registered and not revoked by the uploader, is rejected with **400 `EVIDENCE_UNSIGNED`**, before anything is stored: no database row and no file left behind. The API verifies with `@simplewebauthn/server`, requiring user verification on the device. AI agents (the MCP server) cannot upload evidence: the signature is a person's |
| **What is kept** | The whole assertion (authenticator data, client data, signature) and the passkey's public key, so anyone can rebuild the challenge from the file hashes and verify the signature **without the platform** |
| **What it means** | *This person, holding this registered passkey, sent exactly these files for this stage.* It is not a judgement on the content: PropNexus does not certify or validate documents, and it does not verify signatures inside them (a signed PDF, for instance) (D-026) |
| **Attribution, still** | The earlier rule stays as a second check: evidence that declares itself authoritative (issued by an external authority) without saying which authority is rejected with **400 `EVIDENCE_UNATTRIBUTED`** on upload and edit, and a stage cannot be completed with such evidence (**409 `STAGE_EVIDENCE_UNATTRIBUTED`**) (D-028) |
| **On Preprod** | Stage 2 of the §4 project: signed upload anchored in `bd39564653f5f9d65c9f30b691c1fd78e6353e9926936668e2b179668a7da4f0`, then `InProgress` (`df0d87c235e51d0e74e65cab31e8940fa4b84b83c0c49ba41de79a62cc3eded6`) and `Completed` (`5ecb33446ceb90527533a6653363def17df59c25a7c9f739ad8b8f8fb40a8725`) |
| **Tests** | `apps/api/test/evidencia-firmada.test.ts`: *"firmado: entra, guarda la aserción entera y cualquiera la re-verifica sin la API"* (it verifies with the library alone, no API), the `EVIDENCE_UNSIGNED` cases (no signature, a malformed one, an unregistered passkey, another person's passkey, a revoked one, a signature over another stage or over other files) and *"la API y la web arman el mismo challenge"*. Attribution: `apps/api/test/evidence-upload.test.ts`, `describe("POST .../evidence · evidencia authoritative sin autoridad emisora (D-028)")` |

## 6 · "Telemetry for … error budgets"

The error-budget target, the indicator it is measured on, and where the data comes from are in
[`5-ops/monitoring-screenshots.pdf`](5-ops/monitoring-screenshots.pdf), section *"How this also
covers Output 4's telemetry"*.
