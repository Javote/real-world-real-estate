import {
  generateEmulatorAccount,
  Lucid,
  mintingPolicyToId,
  paymentCredentialOf,
  scriptFromNative
} from "@lucid-evolution/lucid";
import { Emulator } from "@lucid-evolution/provider";
import { buildStageDatum, politicaDeUnaClave, type StagePolicy } from "@plataforma/shared";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeStageDatum } from "./codec";
import { AnchorRejectedError } from "./port";
import {
  CONSULTA_TIMEOUT_MS,
  consultarHoras,
  enviarReintentando,
  KOIOS_ESPERA_REENVIO_MS,
  KOIOS_REENVIOS,
  KOIOS_TXIDS_POR_PEDIDO,
  LucidAnchorAdapter,
  PENDING_UTXO_TTL_MS,
  THREAD_MIN_LOVELACE
} from "./real";

const fuente = {
  id: "clh3k9x0000008l3fstage01",
  projectId: "clh3k9x0000008l3fproj01",
  sequenceOrder: 1,
  validationCritical: true,
  state: "Pending" as const
};

const root = "a".repeat(64);

const conRelojDePrueba = <A, E>(prueba: Effect.Effect<A, E>) =>
  Effect.runPromise(prueba.pipe(Effect.provide(TestClock.layer())));

let emulator: Emulator;
let adapter: LucidAnchorAdapter;
let lucid: Awaited<ReturnType<typeof Lucid>>;
let desfase: number;

beforeEach(async () => {
  const cuenta = generateEmulatorAccount({ lovelace: 500_000_000n });
  emulator = new Emulator([cuenta]);
  desfase = 0;
  lucid = await Lucid(emulator, "Custom");
  lucid.selectWallet.fromSeed(cuenta.seedPhrase);
  adapter = await LucidAnchorAdapter.create({
    lucid,
    network: "Custom",
    now: () => emulator.now() + desfase
  });
});

async function abrirHilo(datum = buildStageDatum(fuente)) {
  const recibo = await adapter.openThread({ datum });
  emulator.awaitBlock(1);
  return recibo;
}

describe("openThread contra el validador real", () => {
  it("acuña el thread token y deja el hilo en Pending", async () => {
    const recibo = await abrirHilo();

    expect(recibo.txid).toMatch(/^[0-9a-f]{64}$/);
    const prueba = await adapter.verify(recibo.txid);
    expect(prueba?.datum.state).toBe("Pending");
    expect(prueba?.datum.stageRef).toBe(buildStageDatum(fuente).stageRef);
  });

  it("sin Blockfrost configurado, blockTimestamp es null — no el reloj del proceso", async () => {
    const recibo = await abrirHilo();
    const prueba = await adapter.verify(recibo.txid);
    expect(prueba?.blockTimestamp).toBeNull();
  });

  it("el script rechaza nacer fuera de Pending", async () => {
    await expect(
      adapter.openThread({ datum: buildStageDatum({ ...fuente, state: "InProgress" }) })
    ).rejects.toThrow(/failed script execution/);
  });

  it("el script rechaza nacer con evidencia ya puesta", async () => {
    await expect(
      adapter.openThread({ datum: buildStageDatum({ ...fuente, evidenceRoot: root }) })
    ).rejects.toThrow(/failed script execution/);
  });
});

describe("advanceThread contra el validador real", () => {
  it("mueve el hilo de Pending a InProgress", async () => {
    const abierto = await abrirHilo();
    const previous = buildStageDatum(fuente);
    const next = buildStageDatum({ ...fuente, state: "InProgress" });

    const avance = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous,
      next
    });
    emulator.awaitBlock(1);

    const prueba = await adapter.verify(avance.txid);
    expect(prueba?.datum.state).toBe("InProgress");
    expect(avance.outputRef).not.toBe(abierto.outputRef);
  });

  it("busca la cabeza del hilo en la dirección del script, sin utxosByOutRef (el de Koios no decodifica)", async () => {
    const abierto = await abrirHilo();
    // Otro proceso, sin la vista local del que acuñó: la cabeza sale del proveedor.
    const otro = await LucidAnchorAdapter.create({
      lucid,
      network: "Custom",
      now: () => emulator.now()
    });
    vi.spyOn(lucid, "utxosByOutRef").mockRejectedValue(
      new Error(
        'ParseError: ["collateral_output"]["asset_list"] Expected ReadonlyArray, actual "[]"'
      )
    );

    const avance = await otro.advanceThread({
      outputRef: abierto.outputRef,
      previous: buildStageDatum(fuente),
      next: buildStageDatum({ ...fuente, state: "InProgress" })
    });
    emulator.awaitBlock(1);

    expect((await otro.verify(avance.txid))?.datum.state).toBe("InProgress");
  });

  it("el script rechaza una transición fuera de la tabla", async () => {
    const abierto = await abrirHilo();

    await expect(
      adapter.advanceThread({
        outputRef: abierto.outputRef,
        previous: buildStageDatum(fuente),
        next: buildStageDatum({
          ...fuente,
          state: "Completed",
          evidenceRoot: root,
          completedAt: emulator.now()
        })
      })
    ).rejects.toThrow(/failed script execution/);
  });

  it("el script rechaza completar un stage crítico sin commitment", async () => {
    const abierto = await abrirHilo();
    const enCurso = buildStageDatum({ ...fuente, state: "InProgress" });
    const paso = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: buildStageDatum(fuente),
      next: enCurso
    });
    emulator.awaitBlock(1);

    await expect(
      adapter.advanceThread({
        outputRef: paso.outputRef,
        previous: enCurso,
        next: buildStageDatum({ ...fuente, state: "Completed", completedAt: emulator.now() })
      })
    ).rejects.toThrow(/failed script execution/);
  });

  it("completa el stage crítico cuando el commitment está", async () => {
    const abierto = await abrirHilo();
    const enCurso = buildStageDatum({ ...fuente, state: "InProgress" });
    const paso = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: buildStageDatum(fuente),
      next: enCurso
    });
    emulator.awaitBlock(1);

    const completo = buildStageDatum({
      ...fuente,
      state: "Completed",
      evidenceRoot: root,
      completedAt: emulator.now()
    });
    const cierre = await adapter.advanceThread({
      outputRef: paso.outputRef,
      previous: enCurso,
      next: completo
    });
    emulator.awaitBlock(1);

    const prueba = await adapter.verify(cierre.txid);
    expect(prueba?.datum.state).toBe("Completed");
    expect(prueba?.datum.evidenceRoot).toBe(root);
  });

  it("el script rechaza salir del estado terminal", async () => {
    const abierto = await abrirHilo();
    const enCurso = buildStageDatum({ ...fuente, state: "InProgress" });
    const paso = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: buildStageDatum(fuente),
      next: enCurso
    });
    emulator.awaitBlock(1);

    const completo = buildStageDatum({
      ...fuente,
      state: "Completed",
      evidenceRoot: root,
      completedAt: emulator.now()
    });
    const cierre = await adapter.advanceThread({
      outputRef: paso.outputRef,
      previous: enCurso,
      next: completo
    });
    emulator.awaitBlock(1);

    await expect(
      adapter.advanceThread({
        outputRef: cierre.outputRef,
        previous: completo,
        next: buildStageDatum({
          ...fuente,
          state: "Observed",
          evidenceRoot: root,
          completedAt: completo.completedAt
        })
      })
    ).rejects.toThrow(/failed script execution/);
  });

  it.each([
    ["abc#xyz", "ni el hash ni el índice son válidos"],
    [`${"a".repeat(64)}#-1`, "índice negativo"],
    [`${"a".repeat(64)}#xyz`, "índice no numérico"],
    ["no-es-hex64#0", "hash mal formado"]
  ])("rechaza un outputRef mal formado (%s: %s) con BAD_OUTPUT_REF", async (outputRef) => {
    await expect(
      adapter.advanceThread({
        outputRef,
        previous: buildStageDatum(fuente),
        next: buildStageDatum({ ...fuente, state: "InProgress" })
      })
    ).rejects.toMatchObject({ code: "BAD_OUTPUT_REF" });
  });
});

describe("el outputRef del recibo se busca, no se supone (SPEC-407)", () => {
  async function utxoDe(outputRef: string) {
    const [txHash, indice] = outputRef.split("#") as [string, string];
    const [utxo] = await lucid.utxosByOutRef([{ txHash, outputIndex: Number(indice) }]);
    return utxo;
  }

  function unitDe(stageRef: string) {
    return `${adapter.policyId}${stageRef}`;
  }

  it("openThread: el outputRef es el UTxO que lleva el thread token, leído de la cadena", async () => {
    const datum = buildStageDatum(fuente);
    const recibo = await abrirHilo(datum);

    const utxo = await utxoDe(recibo.outputRef);

    expect(utxo?.address).toBe(adapter.address);
    expect(utxo?.assets[unitDe(datum.stageRef)]).toBe(1n);
  });

  it("advanceThread: el outputRef lleva el token y el UTxO viejo queda gastado", async () => {
    const previous = buildStageDatum(fuente);
    const abierto = await abrirHilo(previous);

    const avance = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous,
      next: buildStageDatum({ ...fuente, state: "InProgress" })
    });
    emulator.awaitBlock(1);

    expect((await utxoDe(avance.outputRef))?.assets[unitDe(previous.stageRef)]).toBe(1n);
    expect(await utxoDe(abierto.outputRef)).toBeUndefined();
  });

  it("si el hilo no sale en el índice 0, devuelve el índice donde salió", async () => {
    const newTx = lucid.newTx.bind(lucid);
    const espia = vi
      .spyOn(lucid, "newTx")
      .mockImplementationOnce(() =>
        newTx().pay.ToAddress(adapter.walletAddress, { lovelace: THREAD_MIN_LOVELACE })
      );

    try {
      const datum = buildStageDatum(fuente);
      const recibo = await abrirHilo(datum);

      expect(recibo.outputRef).toBe(`${recibo.txid}#1`);
      expect((await utxoDe(recibo.outputRef))?.assets[unitDe(datum.stageRef)]).toBe(1n);

      const avance = await adapter.advanceThread({
        outputRef: recibo.outputRef,
        previous: datum,
        next: buildStageDatum({ ...fuente, state: "InProgress" })
      });
      emulator.awaitBlock(1);
      expect((await adapter.verify(avance.txid))?.datum.state).toBe("InProgress");
    } finally {
      espia.mockRestore();
    }
  });

  it("anchorCommitment: el recibo no tiene outputRef, y el tipo no deja pedirlo", async () => {
    const recibo = await adapter.anchorCommitment({ sha256: "e".repeat(64), reference: "ev_407" });

    expect(recibo).not.toHaveProperty("outputRef");
    // @ts-expect-error — MetadataAnchorReceipt no tiene outputRef
    recibo.outputRef;
  });

  it.each([
    ["ninguna salida al script", () => []],
    [
      "una salida al script sin el thread token",
      (txid: string) => [
        { txHash: txid, outputIndex: 0, address: adapter.address, assets: { lovelace: 2n } }
      ]
    ]
  ])(
    "una transacción de hilo enviada con %s lanza, con el txid en el mensaje",
    async (_, salidas) => {
      const txid = "f".repeat(64);
      const espia = vi
        .spyOn(adapter as unknown as { enviar: (tx: unknown) => Promise<unknown> }, "enviar")
        .mockResolvedValueOnce({ txid, salidas: salidas(txid) });

      try {
        await expect(adapter.openThread({ datum: buildStageDatum(fuente) })).rejects.toThrow(
          new RegExp(`${txid}.*no dejó el hilo`)
        );
      } finally {
        espia.mockRestore();
      }
    }
  );
});

describe("verify: un UTxO en el script no es un hilo hasta que lleva el thread token (SPEC-408)", () => {
  const datum = buildStageDatum(fuente);

  async function enviarDirecto(tx: ReturnType<typeof lucid.newTx>) {
    const firmada = await (await tx.complete()).sign.withWallet().complete();
    const txid = await firmada.submit();
    emulator.awaitBlock(1);
    return txid;
  }

  it("un pago al script con un datum válido y sin token da null, no un proof", async () => {
    const txid = await enviarDirecto(
      lucid
        .newTx()
        .pay.ToContract(
          adapter.address,
          { kind: "inline", value: encodeStageDatum(datum) },
          { lovelace: THREAD_MIN_LOVELACE }
        )
    );

    expect(await adapter.verify(txid)).toBeNull();
  });

  it("avanzar sobre un UTxO del script sin el token del stage no llega a armar la transacción", async () => {
    const txid = await enviarDirecto(
      lucid
        .newTx()
        .pay.ToContract(
          adapter.address,
          { kind: "inline", value: encodeStageDatum(datum) },
          { lovelace: THREAD_MIN_LOVELACE }
        )
    );

    await expect(
      adapter.advanceThread({
        outputRef: `${txid}#0`,
        previous: datum,
        next: buildStageDatum({ ...fuente, state: "InProgress" })
      })
    ).rejects.toMatchObject({ code: "UNKNOWN_THREAD" });
  });

  it("con un token de otra policy y el mismo nombre de asset, da null", async () => {
    const otraPolicy = scriptFromNative({
      type: "sig",
      keyHash: paymentCredentialOf(adapter.walletAddress).hash
    });
    const unit = `${mintingPolicyToId(otraPolicy)}${datum.stageRef}`;

    const txid = await enviarDirecto(
      lucid
        .newTx()
        .mintAssets({ [unit]: 1n })
        .attach.MintingPolicy(otraPolicy)
        .pay.ToContract(
          adapter.address,
          { kind: "inline", value: encodeStageDatum(datum) },
          { lovelace: THREAD_MIN_LOVELACE, [unit]: 1n }
        )
    );

    expect(await adapter.verify(txid)).toBeNull();
  });

  it("con nuestro token pero de otro stage que el del datum, da null", async () => {
    const abierto = await abrirHilo(datum);
    const [vivo] = await lucid.utxosByOutRef([
      { txHash: abierto.txid, outputIndex: Number(abierto.outputRef.split("#")[1]) }
    ]);
    const otroStage = buildStageDatum({ ...fuente, id: "clh3k9x0000008l3fstage99" });

    // El proveedor devuelve el hilo de v1 con el datum de otro stage; en v2 no hay nada.
    const espia = vi
      .spyOn(lucid, "utxosAt")
      .mockImplementation(async (direccion) =>
        direccion === adapter.address ? [{ ...vivo!, datum: encodeStageDatum(otroStage) }] : []
      );

    try {
      expect(await adapter.verify(abierto.txid)).toBeNull();
    } finally {
      espia.mockRestore();
    }
  });

  it("el hilo de verdad sigue dando su proof", async () => {
    const abierto = await abrirHilo(datum);
    expect(await adapter.verify(abierto.txid)).toMatchObject({
      txid: abierto.txid,
      outputRef: abierto.outputRef,
      datum
    });
  });
});

describe("findLiveThread — Capa 1, contra el proveedor de verdad", () => {
  it("encuentra el UTxO vivo por stageRef, sin pasar por outputRef ni por verify()", async () => {
    const datum = buildStageDatum(fuente);
    const abierto = await abrirHilo(datum);

    const encontrado = await adapter.findLiveThread(datum.stageRef);

    expect(encontrado).toEqual({ outputRef: abierto.outputRef, datum });
  });

  it("le pide al proveedor el token del stage, no todos los UTxOs del script", async () => {
    const datum = buildStageDatum(fuente);
    const abierto = await abrirHilo(datum);
    const todos = vi.spyOn(lucid, "utxosAt");

    try {
      expect((await adapter.findLiveThread(datum.stageRef))?.outputRef).toBe(abierto.outputRef);
      expect(todos).not.toHaveBeenCalled();
    } finally {
      todos.mockRestore();
    }
  });

  it("sigue al hilo después de un advanceThread", async () => {
    const previous = buildStageDatum(fuente);
    const next = buildStageDatum({ ...fuente, state: "InProgress" });
    await abrirHilo(previous);
    const avance = await adapter.advanceThread({
      outputRef: (await adapter.findLiveThread(previous.stageRef))!.outputRef,
      previous,
      next
    });
    emulator.awaitBlock(1);

    const encontrado = await adapter.findLiveThread(previous.stageRef);

    expect(encontrado).toEqual({ outputRef: avance.outputRef, datum: next });
  });

  it("da null para un stage que nunca minteó", async () => {
    expect(await adapter.findLiveThread("stage-que-no-existe")).toBeNull();
  });

  it("un UTxO de otro stage en la misma dirección no lo confunde: no lleva el unit buscado", async () => {
    await abrirHilo();
    expect(await adapter.findLiveThread("stage-que-tampoco-existe")).toBeNull();
  });
});

describe("v2: el hilo con política (D-112)", () => {
  const otraClave = "ab".repeat(28);

  function conPolitica(politica: StagePolicy, extra: Partial<typeof fuente> = {}) {
    return (cambios: Parameters<typeof buildStageDatum>[0] | object = {}) =>
      buildStageDatum({ ...fuente, ...extra, ...cambios, policy: politica });
  }

  function delPiloto() {
    return politicaDeUnaClave(adapter.operatorKeyHash, { weightBps: 1000 });
  }

  it("la clave del operador es el payment credential de la wallet", async () => {
    expect(adapter.operatorKeyHash).toBe(paymentCredentialOf(adapter.walletAddress).hash);
  });

  it("acuña en la dirección de v2, distinta de la de v1, y la prueba trae la política", async () => {
    const datum = conPolitica(delPiloto())();
    const recibo = await abrirHilo(datum);

    expect(adapter.addressV2).not.toBe(adapter.address);
    const [salida] = await lucid.utxosByOutRef([
      { txHash: recibo.txid, outputIndex: Number(recibo.outputRef.split("#")[1]) }
    ]);
    expect(salida?.address).toBe(adapter.addressV2);
    expect((await adapter.verify(recibo.txid))?.datum).toEqual(datum);
  });

  it("recorre la FSM entera con la política del piloto, contra el validador v2", async () => {
    const d = conPolitica(delPiloto());
    const abierto = await abrirHilo(d());
    const enCurso = d({ state: "InProgress" });
    const paso = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: d(),
      next: enCurso
    });
    emulator.awaitBlock(1);

    const cierre = d({ state: "Completed", evidenceRoot: root, completedAt: emulator.now() });
    const fin = await adapter.advanceThread({
      outputRef: paso.outputRef,
      previous: enCurso,
      next: cierre
    });
    emulator.awaitBlock(1);

    expect((await adapter.verify(fin.txid))?.datum).toEqual(cierre);
    expect(await adapter.findLiveThread(cierre.stageRef)).toEqual({
      outputRef: fin.outputRef,
      datum: cierre
    });
  });

  it("v1 y v2 conviven: cada hilo se encuentra y se avanza con su script", async () => {
    const v1 = buildStageDatum(fuente);
    const v2 = conPolitica(delPiloto(), { id: "clh3k9x0000008l3fstage02" })();
    const abiertoV1 = await abrirHilo(v1);
    const abiertoV2 = await abrirHilo(v2);

    expect((await adapter.findLiveThread(v1.stageRef))?.outputRef).toBe(abiertoV1.outputRef);
    expect((await adapter.findLiveThread(v2.stageRef))?.outputRef).toBe(abiertoV2.outputRef);

    const pasoV1 = await adapter.advanceThread({
      outputRef: abiertoV1.outputRef,
      previous: v1,
      next: { ...v1, state: "InProgress" }
    });
    emulator.awaitBlock(1);
    expect((await adapter.verify(pasoV1.txid))?.datum.state).toBe("InProgress");
  });

  it("el validador v2 rechaza reescribir la política al avanzar", async () => {
    const d = conPolitica(delPiloto());
    const abierto = await abrirHilo(d());
    await expect(
      adapter.advanceThread({
        outputRef: abierto.outputRef,
        previous: d(),
        next: { ...d({ state: "InProgress" }), policy: { ...delPiloto(), weightBps: 2000 } }
      })
    ).rejects.toThrow(/failed script execution/);
  });

  it("si la política pide otra clave y el respaldo tampoco es el operador: POLICY_SIGNERS_MISSING", async () => {
    const ajena = politicaDeUnaClave(otraClave, { weightBps: 1000 });
    const d = conPolitica(ajena);
    const abierto = await abrirHilo(d());

    const error = await adapter
      .advanceThread({
        outputRef: abierto.outputRef,
        previous: d(),
        next: d({ state: "InProgress" })
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AnchorRejectedError);
    expect(error).toMatchObject({ code: "POLICY_SIGNERS_MISSING" });
  });

  it("con el respaldo en el operador pero el plazo sin vencer: POLICY_DEADLINE_NOT_REACHED", async () => {
    const politica = {
      ...delPiloto(),
      start: { keys: [otraClave], threshold: 1 },
      deadline: emulator.now() + 60 * 60 * 1000
    };
    const d = conPolitica(politica);
    const abierto = await abrirHilo(d());

    await expect(
      adapter.advanceThread({
        outputRef: abierto.outputRef,
        previous: d(),
        next: d({ state: "InProgress" })
      })
    ).rejects.toMatchObject({ code: "POLICY_DEADLINE_NOT_REACHED" });
  });

  it("firmaElOperador mira la misma cota que la tx: el plazo más el margen del tip", async () => {
    const conPlazo = (deadline: number) => ({
      ...delPiloto(),
      start: { keys: [otraClave], threshold: 1 },
      deadline
    });
    const origen = emulator.now();
    desfase = 10 * 60 * 1000;
    // La cota inferior es ahora − TIP_LAG_MARGIN_MS (2 min): con el reloj en +10 min, un plazo en
    // +9 min ya pasó pero la tx todavía no lo puede probar; uno en +7 min, sí.
    expect(await adapter.firmaElOperador(conPlazo(origen + 9 * 60 * 1000), "InProgress")).toBe(
      false
    );
    expect(await adapter.firmaElOperador(conPlazo(origen + 7 * 60 * 1000), "InProgress")).toBe(
      true
    );
    // Juzgar lo firma `review`, que es el operador: el plazo no importa.
    expect(await adapter.firmaElOperador(conPlazo(origen + 60 * 60 * 1000), "Completed")).toBe(
      true
    );
  });

  it("vencido el plazo, el respaldo firma solo y el validador v2 lo acepta", async () => {
    const politica = {
      ...delPiloto(),
      start: { keys: [otraClave], threshold: 1 },
      deadline: emulator.now() - 10 * 60 * 1000
    };
    const d = conPolitica(politica);
    const abierto = await abrirHilo(d());

    const paso = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: d(),
      next: d({ state: "InProgress" })
    });
    emulator.awaitBlock(1);
    expect((await adapter.verify(paso.txid))?.datum.state).toBe("InProgress");
  });

  it("v1 sigue bloqueando 2 ADA; v2, el mínimo de su datum completo, que es más", async () => {
    const bloqueado = async (datum: ReturnType<typeof buildStageDatum>) => {
      const recibo = await abrirHilo(datum);
      const [salida] = await lucid.utxosByOutRef([
        { txHash: recibo.txid, outputIndex: Number(recibo.outputRef.split("#")[1]) }
      ]);
      return salida!.assets.lovelace;
    };
    const v1 = await bloqueado(buildStageDatum(fuente));
    const v2 = await bloqueado(conPolitica(delPiloto(), { id: "clh3k9x0000008l3fstage03" })());
    expect(v1).toBe(THREAD_MIN_LOVELACE);
    // Con la política del piloto (una clave por conjunto) y el coinsPerUtxoByte de hoy (4310).
    expect(v2).toBe(2_107_590n);
  });

  it("verify no acepta, en la dirección de v2, un datum sin política", async () => {
    const abierto = await abrirHilo(conPolitica(delPiloto())());
    const [vivo] = await lucid.utxosByOutRef([
      { txHash: abierto.txid, outputIndex: Number(abierto.outputRef.split("#")[1]) }
    ]);
    const espia = vi
      .spyOn(lucid, "utxosAt")
      .mockImplementation(async (direccion) =>
        direccion === adapter.addressV2
          ? [{ ...vivo!, datum: encodeStageDatum(buildStageDatum(fuente)) }]
          : []
      );
    try {
      expect(await adapter.verify(abierto.txid)).toBeNull();
    } finally {
      espia.mockRestore();
    }
  });

  it("con el reference script de v1 publicado, un hilo v2 lleva su script adentro", async () => {
    await adapter.publishReferenceScript("v1");
    emulator.awaitBlock(1);

    const d = conPolitica(delPiloto());
    const abierto = await abrirHilo(d());
    const paso = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: d(),
      next: d({ state: "InProgress" })
    });
    emulator.awaitBlock(1);
    expect((await adapter.verify(paso.txid))?.datum.state).toBe("InProgress");
  });
});

describe("la dirección y la policy", () => {
  it("salen del blueprint y del admin de la wallet, no de configuración", async () => {
    expect(adapter.address.startsWith("addr_test1")).toBe(true);
    expect(adapter.policyId).toMatch(/^[0-9a-f]{56}$/);
  });
});

describe("create — defaults", () => {
  it("sin `now` explícito, usa Date.now() del proceso", async () => {
    const sinNow = await LucidAnchorAdapter.create({ lucid, network: "Custom" });
    const recibo = await sinNow.anchorCommitment({
      sha256: "d".repeat(64),
      reference: "ev_default_now"
    });
    expect(recibo.txid).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("anchorEvidence · el camino de metadata (D-006)", () => {
  const sha256 = "b".repeat(64);

  it("ancla el hash sin tocar el hilo ni el thread token", async () => {
    const recibo = await adapter.anchorCommitment({ sha256, reference: "ev_123" });
    emulator.awaitBlock(1);

    expect(recibo.txid).toMatch(/^[0-9a-f]{64}$/);
    expect(await adapter.verify(recibo.txid)).toBeNull();
  });

  it("rechaza lo que no sea un SHA-256", async () => {
    await expect(adapter.anchorCommitment({ sha256: "corto", reference: "ev" })).rejects.toThrow(
      /SHA-256/
    );
  });

  it("rechaza una ref que no entre en un string de metadata", async () => {
    await expect(adapter.anchorCommitment({ sha256, reference: "x".repeat(65) })).rejects.toThrow(
      /no entra/
    );
  });
});

describe("consultarHoras", () => {
  const consulta = {
    proveedor: "Koios",
    url: "https://preprod.koios.rest/api/v1/tx_info",
    init: {},
    segundos: (): [string, number][] => []
  } as const;

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["las cabeceras", (colgado: Promise<never>) => colgado],
    [
      "el cuerpo",
      async (colgado: Promise<never>) => ({ ok: true, status: 200, json: () => colgado })
    ]
  ])("vence a los 10 s si no llegan %s, y corta el pedido", async (_que, responder) => {
    let senal: AbortSignal | undefined;
    vi.stubGlobal("fetch", (_url: string, init: { signal: AbortSignal }) => {
      senal = init.signal;
      return responder(new Promise<never>(() => {}));
    });

    await conRelojDePrueba(
      Effect.gen(function* () {
        const fibra = yield* Effect.forkChild(
          Effect.flip(consultarHoras(["a".repeat(64)], consulta))
        );
        yield* TestClock.adjust(CONSULTA_TIMEOUT_MS - 1);
        expect(senal?.aborted).toBe(false);
        yield* TestClock.adjust(1);
        expect((yield* Fiber.join(fibra)).message).toMatch(/^Koios no contestó en 10000ms/);
        expect(senal?.aborted).toBe(true);
      })
    );
  });

  it("una falla de la red dice cuál fue, no que venció el plazo", async () => {
    const sinRed = new TypeError("fetch failed", {
      cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(sinRed));

    await expect(
      Effect.runPromise(consultarHoras(["a".repeat(64)], consulta))
    ).rejects.toMatchObject({
      message: `No se pudo consultar ${"a".repeat(64)} en Koios: ECONNRESET: read ECONNRESET`,
      cause: sinRed
    });
  });
});

describe("confirmedAt contra Blockfrost", () => {
  it("con 404 sigue dando null, como antes del timeout", async () => {
    const fetchQueContesta404 = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchQueContesta404);

    try {
      const conBlockfrost = await LucidAnchorAdapter.create({
        lucid,
        network: "Custom",
        now: () => emulator.now(),
        blockfrost: { url: "https://cardano-preprod.blockfrost.io/api/v0", apiKey: "k" }
      });

      expect(await conBlockfrost.confirmedAt("a".repeat(64))).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Blockfrost no acepta una lista: de a un TXID por pedido", async () => {
    const conBlockfrost = await LucidAnchorAdapter.create({
      lucid,
      network: "Custom",
      now: () => emulator.now(),
      blockfrost: { url: "https://blockfrost.test", apiKey: "k" }
    });
    expect(conBlockfrost.txidsPorPedido).toBe(1);
  });

  it("con 200 y block_time, confirmedAt lo pasa a milisegundos", async () => {
    const fetchQueContesta200 = vi.fn(
      async () => new Response(JSON.stringify({ block_time: 1_700_000_000 }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchQueContesta200);

    try {
      const conBlockfrost = await LucidAnchorAdapter.create({
        lucid,
        network: "Custom",
        now: () => emulator.now(),
        blockfrost: { url: "https://cardano-preprod.blockfrost.io/api/v0", apiKey: "k" }
      });

      expect(await conBlockfrost.confirmedAt("a".repeat(64))).toBe(1_700_000_000_000);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("con 200 pero sin block_time numérico, da null en vez de NaN", async () => {
    const fetchSinBlockTime = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
    vi.stubGlobal("fetch", fetchSinBlockTime);

    try {
      const conBlockfrost = await LucidAnchorAdapter.create({
        lucid,
        network: "Custom",
        now: () => emulator.now(),
        blockfrost: { url: "https://cardano-preprod.blockfrost.io/api/v0", apiKey: "k" }
      });

      expect(await conBlockfrost.confirmedAt("a".repeat(64))).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("un error de verdad de Blockfrost (no 404) se propaga, no se confunde con 'no confirmó'", async () => {
    const fetchQueContesta500 = vi.fn(async () => new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetchQueContesta500);

    try {
      const conBlockfrost = await LucidAnchorAdapter.create({
        lucid,
        network: "Custom",
        now: () => emulator.now(),
        blockfrost: { url: "https://cardano-preprod.blockfrost.io/api/v0", apiKey: "k" }
      });

      await expect(conBlockfrost.confirmedAt("a".repeat(64))).rejects.toThrow(
        /Blockfrost respondió 500/
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("con Koios", () => {
  const koios = { url: "https://preprod.koios.rest/api/v1" };
  const conKoios = () =>
    LucidAnchorAdapter.create({ lucid, network: "Custom", now: () => emulator.now(), koios });

  it("confirmedAt pide tx_info por POST y pasa tx_timestamp a milisegundos", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify([{ tx_hash: "a".repeat(64), tx_timestamp: 1_700_000_000 }]), {
          status: 200
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await (await conKoios()).confirmedAt("a".repeat(64))).toBe(1_700_000_000_000);
      expect(fetchMock).toHaveBeenCalledWith(
        `${koios.url}/tx_info`,
        expect.objectContaining({ method: "POST" })
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("horasDeBloque pide todos los TXID en un solo pedido, y la que Koios no conoce no está", async () => {
    const [una, otra, sinBloque, desconocida] = ["a", "b", "c", "d"].map((c) => c.repeat(64)) as [
      string,
      string,
      string,
      string
    ];
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json([
        // Koios no respeta el orden pedido.
        { tx_hash: otra, tx_timestamp: 1_700_000_020 },
        { tx_hash: una, tx_timestamp: 1_700_000_000 },
        { tx_hash: sinBloque, tx_timestamp: null }
      ])
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const puerto = await conKoios();
      expect(puerto.txidsPorPedido).toBe(KOIOS_TXIDS_POR_PEDIDO);
      const pedidos = [una, otra, sinBloque, desconocida];
      expect(await puerto.horasDeBloque(pedidos)).toEqual(
        new Map([
          [una, 1_700_000_000_000],
          [otra, 1_700_000_020_000]
        ])
      );
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1].body))._tx_hashes).toEqual(pedidos);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("si falla un pedido de varias, el error dice cuántas", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 500 }))
    );
    try {
      await expect(
        (await conKoios()).horasDeBloque(["a".repeat(64), "b".repeat(64)])
      ).rejects.toThrow(/2 transacciones en Koios/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("una lista vacía es que Koios no la conoce todavía: null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("[]", { status: 200 }))
    );
    try {
      expect(await (await conKoios()).confirmedAt("a".repeat(64))).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("un status que no es 2xx se propaga", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 500 }))
    );
    try {
      await expect((await conKoios()).confirmedAt("a".repeat(64))).rejects.toThrow(
        /Koios respondió 500/
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("un 404 de Koios es un error, no que la transacción no exista", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 }))
    );
    try {
      await expect((await conKoios()).confirmedAt("a".repeat(64))).rejects.toThrow(
        /Koios respondió 404/
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("si quien pregunta deja de esperar, se corta el pedido", async () => {
    let senal: AbortSignal | undefined;
    vi.stubGlobal("fetch", (_url: string, init: { signal: AbortSignal }) => {
      senal = init.signal;
      return new Promise(() => {});
    });
    try {
      const quienPregunta = new AbortController();
      const consulta = (await conKoios()).confirmedAt("a".repeat(64), quienPregunta.signal);
      quienPregunta.abort();
      await expect(consulta).rejects.toThrow();
      expect(senal?.aborted).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ancla igual que con Blockfrost: el envío pasa por el reenvío", async () => {
    const recibo = await (await conKoios()).openThread({ datum: buildStageDatum(fuente) });
    expect(recibo).toMatchObject({ txid: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });
});

describe("enviarReintentando — el nodo de Koios que todavía no vio a la madre", () => {
  const noVe = new Error(
    'ConwayMempoolFailure "All inputs are spent. Transaction has probably already been included"'
  );

  it("reenvía la misma tx cada 5 s hasta que el nodo ve las entradas", async () => {
    const enviar = vi
      .fn()
      .mockRejectedValueOnce(noVe)
      .mockRejectedValueOnce(noVe)
      .mockResolvedValue("tx");

    await conRelojDePrueba(
      Effect.gen(function* () {
        const fibra = yield* Effect.forkChild(enviarReintentando(enviar));
        yield* TestClock.adjust(KOIOS_ESPERA_REENVIO_MS - 1);
        expect(enviar).toHaveBeenCalledTimes(1);
        yield* TestClock.adjust(1);
        expect(enviar).toHaveBeenCalledTimes(2);
        yield* TestClock.adjust(KOIOS_ESPERA_REENVIO_MS);
        expect(yield* Fiber.join(fibra)).toBe("tx");
        expect(enviar).toHaveBeenCalledTimes(3);
      })
    );
  });

  it("otro rechazo sale en el acto, sin reenviar", async () => {
    const enviar = vi.fn().mockRejectedValue(new Error("ValueNotConservedUTxO"));
    await expect(Effect.runPromise(enviarReintentando(enviar))).rejects.toThrow(
      /ValueNotConserved/
    );
    expect(enviar).toHaveBeenCalledOnce();
  });

  it("se rinde después de KOIOS_REENVIOS reenvíos, con el error del nodo", async () => {
    const enviar = vi.fn().mockRejectedValue(noVe);
    await conRelojDePrueba(
      Effect.gen(function* () {
        const fibra = yield* Effect.forkChild(Effect.flip(enviarReintentando(enviar)));
        yield* TestClock.adjust(KOIOS_ESPERA_REENVIO_MS * KOIOS_REENVIOS);
        expect(yield* Fiber.join(fibra)).toBe(noVe);
      })
    );
    expect(enviar).toHaveBeenCalledTimes(KOIOS_REENVIOS + 1);
  });
});

describe("awaitConfirmation", () => {
  it("devuelve el AnchorProof cuando el hilo confirmó", async () => {
    const recibo = await abrirHilo();
    expect(await adapter.awaitConfirmation(recibo.txid)).toMatchObject({ txid: recibo.txid });
  });

  it("verify() da null sin construir el proof, si el proveedor todavía no confirmó", async () => {
    const noConfirmo = vi.spyOn(lucid, "awaitTx").mockResolvedValue(false);
    try {
      expect(await adapter.verify("f".repeat(64))).toBeNull();
    } finally {
      noConfirmo.mockRestore();
    }
  });

  it("rechaza si verify() no encuentra un AnchorProof", async () => {
    const sinProof = vi.spyOn(adapter, "verify").mockResolvedValue(null);
    try {
      await expect(adapter.awaitConfirmation("f".repeat(64))).rejects.toThrow(/no confirmó/);
    } finally {
      sinProof.mockRestore();
    }
  });
});

describe("dos anclajes dentro del mismo bloque", () => {
  const unHash = "a".repeat(64);
  const otroHash = "b".repeat(64);

  it("el segundo no se arma contra el UTxO que gastó el primero", async () => {
    const primero = await adapter.anchorCommitment({ sha256: unHash, reference: "ev_1" });
    const segundo = await adapter.anchorCommitment({ sha256: otroHash, reference: "ev_2" });

    expect(segundo.txid).not.toBe(primero.txid);

    emulator.awaitBlock(1);
    const enLaWallet = await emulator.getUtxos(adapter.walletAddress);
    expect(enLaWallet.map((u) => u.txHash)).toContain(segundo.txid);
  });

  it("aguantan pedidos concurrentes, que es lo que la cola resuelve", async () => {
    const [primero, segundo] = await Promise.all([
      adapter.anchorCommitment({ sha256: unHash, reference: "ev_1" }),
      adapter.anchorCommitment({ sha256: otroHash, reference: "ev_2" })
    ]);

    expect(primero.txid).not.toBe(segundo.txid);
  });

  it("un anclaje que falla no arrastra al siguiente", async () => {
    await expect(
      adapter.openThread({ datum: buildStageDatum({ ...fuente, state: "InProgress" }) })
    ).rejects.toThrow(/failed script execution/);

    const recibo = await adapter.anchorCommitment({ sha256: unHash, reference: "ev_1" });
    expect(recibo.txid).toMatch(/^[0-9a-f]{64}$/);
  });

  it("el hilo avanza sin esperar a que el bloque lo publique", async () => {
    const abierto = await adapter.openThread({ datum: buildStageDatum(fuente) });
    const avance = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: buildStageDatum(fuente),
      next: buildStageDatum({ ...fuente, state: "InProgress" })
    });
    emulator.awaitBlock(1);

    const prueba = await adapter.verify(avance.txid);
    expect(prueba?.datum.state).toBe("InProgress");
  });

  it("el hilo ya gastado deja de estar disponible", async () => {
    const abierto = await adapter.openThread({ datum: buildStageDatum(fuente) });
    const enCurso = buildStageDatum({ ...fuente, state: "InProgress" });
    await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: buildStageDatum(fuente),
      next: enCurso
    });

    await expect(
      adapter.advanceThread({
        outputRef: abierto.outputRef,
        previous: buildStageDatum(fuente),
        next: enCurso
      })
    ).rejects.toThrow(/No existe el UTxO/);
  });

  it("un adaptador nuevo encuentra un UTxO que él nunca envió, vía el proveedor", async () => {
    const abierto = await adapter.openThread({ datum: buildStageDatum(fuente) });
    emulator.awaitBlock(1);

    const otroAdaptador = await LucidAnchorAdapter.create({
      lucid,
      network: "Custom",
      now: () => emulator.now()
    });

    const avance = await otroAdaptador.advanceThread({
      outputRef: abierto.outputRef,
      previous: buildStageDatum(fuente),
      next: buildStageDatum({ ...fuente, state: "InProgress" })
    });
    expect(avance.txid).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("la vista local vence", () => {
  it("contesta mientras vale y le devuelve la palabra a la cadena cuando no", async () => {
    const primero = await adapter.openThread({ datum: buildStageDatum(fuente) });
    const avance = await adapter.advanceThread({
      outputRef: primero.outputRef,
      previous: buildStageDatum(fuente),
      next: buildStageDatum({ ...fuente, state: "InProgress" })
    });
    expect(avance.txid).toMatch(/^[0-9a-f]{64}$/);

    const otro = { ...fuente, id: "clh3k9x0000008l3fstage02" };
    const segundo = await adapter.openThread({ datum: buildStageDatum(otro) });

    desfase = PENDING_UTXO_TTL_MS;

    await expect(
      adapter.advanceThread({
        outputRef: segundo.outputRef,
        previous: buildStageDatum(otro),
        next: buildStageDatum({ ...otro, state: "InProgress" })
      })
    ).rejects.toThrow(/No existe el UTxO/);
  });
});

async function saldo(address: string, emu: Emulator): Promise<bigint> {
  const utxos = await emu.getUtxos(address);
  return utxos.reduce((total, u) => total + (u.assets.lovelace ?? 0n), 0n);
}

async function feeDeAbrirHilo(a: LucidAnchorAdapter, emu: Emulator): Promise<bigint> {
  const antes = await saldo(a.walletAddress, emu);
  await a.openThread({ datum: buildStageDatum(fuente) });
  emu.awaitBlock(1);
  const despues = await saldo(a.walletAddress, emu);
  return antes - despues - THREAD_MIN_LOVELACE;
}

describe("el reference script", () => {
  it("referenceScriptOutputRef es null antes de publicar nada", () => {
    expect(adapter.referenceScriptOutputRef("v1")).toBeNull();
  });

  it("se publica, se descubre solo y no se publica dos veces", async () => {
    const publicacion = await adapter.publishReferenceScript("v1");
    emulator.awaitBlock(1);

    expect(publicacion.txid).toMatch(/^[0-9a-f]{64}$/);
    expect(publicacion.outputRef).toBe(adapter.referenceScriptOutputRef("v1"));
    expect(publicacion.lovelace).toBeGreaterThan(0n);

    const otro = await LucidAnchorAdapter.create({
      lucid,
      network: "Custom",
      now: () => emulator.now()
    });
    expect(otro.referenceScriptOutputRef("v1")).toBe(publicacion.outputRef);

    const otraVez = await otro.publishReferenceScript("v1");
    expect(otraVez.txid).toBeNull();
    expect(otraVez.outputRef).toBe(publicacion.outputRef);
  });

  it("tira si el proveedor no dejó ninguna salida con el script adentro", async () => {
    const espia = vi
      .spyOn(adapter as unknown as { enviar: (tx: unknown) => Promise<unknown> }, "enviar")
      .mockResolvedValueOnce({
        txid: "f".repeat(64),
        salidas: []
      });

    try {
      await expect(adapter.publishReferenceScript("v1")).rejects.toThrow(
        /no dejó ninguna salida con el validador adentro/
      );
    } finally {
      espia.mockRestore();
    }
  });

  it("el validador se sigue ejecutando, referenciado en vez de adjunto", async () => {
    await adapter.publishReferenceScript("v1");
    emulator.awaitBlock(1);

    const abierto = await adapter.openThread({ datum: buildStageDatum(fuente) });
    const avance = await adapter.advanceThread({
      outputRef: abierto.outputRef,
      previous: buildStageDatum(fuente),
      next: buildStageDatum({ ...fuente, state: "InProgress" })
    });
    emulator.awaitBlock(1);

    expect((await adapter.verify(avance.txid))?.datum.state).toBe("InProgress");

    await expect(
      adapter.openThread({ datum: buildStageDatum({ ...fuente, state: "InProgress" }) })
    ).rejects.toThrow(/failed script execution/);
  });

  it("no se lo come la selección de monedas cuando la wallet queda corta", async () => {
    const cuenta = generateEmulatorAccount({ lovelace: 12_400_000n });
    const pobre = new Emulator([cuenta]);
    const suLucid = await Lucid(pobre, "Custom");
    suLucid.selectWallet.fromSeed(cuenta.seedPhrase);
    const suAdapter = await LucidAnchorAdapter.create({
      lucid: suLucid,
      network: "Custom",
      now: () => pobre.now()
    });

    await suAdapter.publishReferenceScript("v1");
    pobre.awaitBlock(1);

    await expect(
      suAdapter.anchorCommitment({ sha256: "c".repeat(64), reference: "ev_1" })
    ).rejects.toThrow(/enough funds/);

    const quedan = await pobre.getUtxos(suAdapter.walletAddress);
    expect(quedan.filter((u) => u.scriptRef)).toHaveLength(1);
  });

  it("abarata la transacción, que es la única razón por la que existe", async () => {
    const conAttach = await feeDeAbrirHilo(adapter, emulator);

    const cuenta = generateEmulatorAccount({ lovelace: 500_000_000n });
    const otroEmulator = new Emulator([cuenta]);
    const otroLucid = await Lucid(otroEmulator, "Custom");
    otroLucid.selectWallet.fromSeed(cuenta.seedPhrase);
    const conRef = await LucidAnchorAdapter.create({
      lucid: otroLucid,
      network: "Custom",
      now: () => otroEmulator.now()
    });
    await conRef.publishReferenceScript("v1");
    otroEmulator.awaitBlock(1);

    const feeConRef = await feeDeAbrirHilo(conRef, otroEmulator);

    expect(feeConRef).toBeLessThan(conAttach - 30_000n);
  });
});

describe("el reference script de v2", () => {
  function datumV2(id: string, cambios: { state?: "InProgress" } = {}) {
    return buildStageDatum({
      ...fuente,
      id,
      ...cambios,
      policy: politicaDeUnaClave(adapter.operatorKeyHash, { weightBps: 1000 })
    });
  }

  async function gastoDeAbrir(datum: ReturnType<typeof datumV2>) {
    const antes = await saldo(adapter.walletAddress, emulator);
    const recibo = await adapter.openThread({ datum });
    emulator.awaitBlock(1);
    return { recibo, gasto: antes - (await saldo(adapter.walletAddress, emulator)) };
  }

  it("se publica aparte del de v1, se descubre solo y no se publica dos veces", async () => {
    const publicacion = await adapter.publishReferenceScript("v2");
    emulator.awaitBlock(1);

    expect(publicacion.version).toBe("v2");
    expect(publicacion.txid).toMatch(/^[0-9a-f]{64}$/);
    expect(adapter.referenceScriptOutputRef("v2")).toBe(publicacion.outputRef);
    expect(adapter.referenceScriptOutputRef("v1")).toBeNull();

    const otro = await LucidAnchorAdapter.create({
      lucid,
      network: "Custom",
      now: () => emulator.now()
    });
    expect(otro.referenceScriptOutputRef("v2")).toBe(publicacion.outputRef);
    expect(otro.referenceScriptOutputRef("v1")).toBeNull();
    expect((await otro.publishReferenceScript("v2")).txid).toBeNull();
  });

  it("un hilo v2 lo referencia: el validador se sigue ejecutando y la tx sale más barata", async () => {
    const sinRef = await gastoDeAbrir(datumV2("clh3k9x0000008l3fstage01"));

    await adapter.publishReferenceScript("v2");
    emulator.awaitBlock(1);

    const conRef = await gastoDeAbrir(datumV2("clh3k9x0000008l3fstage02"));
    expect(conRef.gasto).toBeLessThan(sinRef.gasto - 30_000n);

    const avance = await adapter.advanceThread({
      outputRef: conRef.recibo.outputRef,
      previous: datumV2("clh3k9x0000008l3fstage02"),
      next: datumV2("clh3k9x0000008l3fstage02", { state: "InProgress" })
    });
    emulator.awaitBlock(1);
    expect((await adapter.verify(avance.txid))?.datum.state).toBe("InProgress");

    await expect(
      adapter.openThread({ datum: datumV2("clh3k9x0000008l3fstage03", { state: "InProgress" }) })
    ).rejects.toThrow(/failed script execution/);
  });
});
