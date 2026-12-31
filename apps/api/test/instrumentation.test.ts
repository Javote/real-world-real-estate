import type { MessagePort } from "node:worker_threads";
import { context } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentryInit = vi.fn();
class SentryContextManager {
  enable() {
    return this;
  }
}
vi.mock("@sentry/node", () => ({
  init: sentryInit,
  SentryContextManager,
  getDefaultIntegrationsWithoutPerformance: () => [],
  expressIntegration: () => ({ name: "Express" })
}));
// El hook se registra una vez por proceso, y acá el módulo se evalúa en cada test: este solo confirma.
vi.mock("import-in-the-middle/register-hooks.mjs", () => ({
  register: ({ addHookMessagePort: puerto }: { addHookMessagePort: MessagePort }) =>
    puerto.on("message", () => puerto.postMessage("ack")).unref()
}));

let previoSentryDsn: string | undefined;

beforeEach(() => {
  vi.spyOn(context, "disable").mockImplementation(() => {});
  vi.spyOn(context, "setGlobalContextManager").mockReturnValue(true);
  previoSentryDsn = process.env.SENTRY_DSN;
  delete process.env.SENTRY_DSN;
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  if (previoSentryDsn === undefined) delete process.env.SENTRY_DSN;
  else process.env.SENTRY_DSN = previoSentryDsn;
});

describe("initSentry", () => {
  it("con SENTRY_DSN, inicializa con skipOpenTelemetrySetup y sin PII", async () => {
    process.env.SENTRY_DSN = "https://example.invalid/1";
    vi.resetModules();
    const { initSentry } = await import("../src/instrumentation.js");

    initSentry();

    expect(sentryInit).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: "https://example.invalid/1",
        tracesSampleRate: 0,
        sendDefaultPii: false,
        skipOpenTelemetrySetup: true
      })
    );
  });

  it("con SENTRY_DSN, instala el context manager de Sentry: sin él, todo error sale con la primera request", async () => {
    process.env.SENTRY_DSN = "https://example.invalid/1";
    vi.resetModules();
    const { initSentry } = await import("../src/instrumentation.js");
    vi.mocked(context.disable).mockClear();
    vi.mocked(context.setGlobalContextManager).mockClear();

    initSentry();

    expect(context.disable).toHaveBeenCalled();
    expect(context.setGlobalContextManager).toHaveBeenCalledWith(expect.any(SentryContextManager));
  });

  it("sin SENTRY_DSN, no inicializa nada", async () => {
    vi.resetModules();
    const { initSentry } = await import("../src/instrumentation.js");

    initSentry();

    expect(sentryInit).not.toHaveBeenCalled();
    expect(context.setGlobalContextManager).not.toHaveBeenCalled();
  });
});

describe("initOpenTelemetry", () => {
  const ENV = "OTEL_EXPORTER_OTLP_ENDPOINT";
  let previo: string | undefined;

  beforeEach(() => {
    previo = process.env[ENV];
    delete process.env[ENV];
  });

  afterEach(() => {
    if (previo === undefined) delete process.env[ENV];
    else process.env[ENV] = previo;
  });

  function depsFalsas() {
    const start = vi.fn();
    const shutdown = vi.fn().mockResolvedValue(undefined);
    const NodeSDK = vi.fn().mockImplementation(function NodeSDK() {
      return { start, shutdown };
    });
    const setLogger = vi.fn();
    return {
      start,
      shutdown,
      NodeSDK,
      setLogger,
      deps: {
        NodeSDK,
        getNodeAutoInstrumentations: vi.fn().mockReturnValue([]),
        OTLPTraceExporter: vi.fn().mockImplementation(function OTLPTraceExporter() {
          return { export: vi.fn() };
        }),
        OTLPMetricExporter: vi.fn().mockImplementation(function OTLPMetricExporter() {
          return { export: vi.fn() };
        }),
        PeriodicExportingMetricReader: vi
          .fn()
          .mockImplementation(function PeriodicExportingMetricReader() {}),
        defaultResource: vi.fn().mockReturnValue({ merge: vi.fn().mockReturnValue({}) }),
        resourceFromAttributes: vi.fn().mockReturnValue({}),
        ATTR_SERVICE_NAME: "service.name",
        diag: { setLogger },
        DiagConsoleLogger: vi.fn().mockImplementation(function DiagConsoleLogger() {}),
        DiagLogLevel: { ERROR: 1 }
      }
    };
  }

  it("con OTEL_EXPORTER_OTLP_ENDPOINT, arranca el NodeSDK y registra el flush en SIGTERM", async () => {
    process.env[ENV] = "https://example.invalid/otlp";
    vi.resetModules();
    const { initOpenTelemetry } = await import("../src/instrumentation.js");

    const { start, shutdown, NodeSDK, setLogger, deps } = depsFalsas();
    initOpenTelemetry(deps);

    expect(setLogger).toHaveBeenCalled();
    expect(NodeSDK).toHaveBeenCalled();
    expect(start).toHaveBeenCalled();

    try {
      process.emit("SIGTERM");
      expect(shutdown).toHaveBeenCalled();
    } finally {
      process.removeAllListeners("SIGTERM");
    }
  });

  it("instrumenta Express una sola vez: `router` apagado, `express` no", async () => {
    process.env[ENV] = "https://example.invalid/otlp";
    vi.resetModules();
    const { initOpenTelemetry } = await import("../src/instrumentation.js");

    const { deps } = depsFalsas();
    try {
      initOpenTelemetry(deps);
    } finally {
      process.removeAllListeners("SIGTERM");
    }

    const config = deps.getNodeAutoInstrumentations.mock.calls[0]?.[0];
    expect(config["@opentelemetry/instrumentation-router"]).toEqual({ enabled: false });
    expect(config["@opentelemetry/instrumentation-express"]).toBeUndefined();
  });

  it("sin OTEL_EXPORTER_OTLP_ENDPOINT, no arranca ningún SDK", async () => {
    vi.resetModules();
    const { initOpenTelemetry } = await import("../src/instrumentation.js");

    const { start, NodeSDK, deps } = depsFalsas();
    initOpenTelemetry(deps);

    expect(NodeSDK).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });
});

describe("el detalle de un envío de OTel que falla", () => {
  function deConexion(address: string) {
    return Object.assign(new Error(`connect ETIMEDOUT ${address}:443`), {
      code: "ETIMEDOUT",
      address,
      port: 443
    });
  }

  it("abre un AggregateError: código, dirección y puerto de cada intento", async () => {
    const { detalleDelError } = await import("../src/instrumentation.js");

    const error = new AggregateError([deConexion("10.0.0.1"), deConexion("2001:db8::1")]);

    expect(detalleDelError(error)).toBe(
      "AggregateError [Error: connect ETIMEDOUT 10.0.0.1:443 ETIMEDOUT 10.0.0.1 443 | " +
        "Error: connect ETIMEDOUT 2001:db8::1:443 ETIMEDOUT 2001:db8::1 443]"
    );
  });

  it("un Error sin código dice nombre y mensaje, y lo que no es Error sale como texto", async () => {
    const { detalleDelError } = await import("../src/instrumentation.js");

    expect(detalleDelError(new TypeError("fetch failed"))).toBe("TypeError: fetch failed");
    expect(detalleDelError("Timeout")).toBe("Timeout");
  });

  it("el exportador escribe el detalle de la falla y le pasa el resultado intacto al SDK", async () => {
    const { conDetalleDeFallas } = await import("../src/instrumentation.js");
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const resultado = { code: 1, error: new AggregateError([deConexion("10.0.0.1")]) };
    const exportador = conDetalleDeFallas(
      {
        export: (_datos: unknown, alTerminar: (r: typeof resultado) => void) =>
          alTerminar(resultado)
      },
      "métricas"
    );

    const alTerminar = vi.fn();
    exportador.export({}, alTerminar);

    expect(consola).toHaveBeenCalledWith(
      "[otel] falló el envío de métricas: AggregateError [Error: connect ETIMEDOUT 10.0.0.1:443 ETIMEDOUT 10.0.0.1 443]"
    );
    expect(alTerminar).toHaveBeenCalledWith(resultado);
  });

  it("un envío que sale bien no escribe nada", async () => {
    const { conDetalleDeFallas } = await import("../src/instrumentation.js");
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const exportador = conDetalleDeFallas(
      {
        export: (_datos: unknown, alTerminar: (r: { code: number }) => void) =>
          alTerminar({ code: 0 })
      },
      "trazas"
    );

    const alTerminar = vi.fn();
    exportador.export({}, alTerminar);

    expect(consola).not.toHaveBeenCalled();
    expect(alTerminar).toHaveBeenCalledWith({ code: 0 });
  });
});

describe("las conexiones salientes", () => {
  it("cada intento tiene 2 s, no los 250 ms de Node: Render no sale por IPv6 y el IPv4 vencía al arrancar", async () => {
    const { getDefaultAutoSelectFamilyAttemptTimeout } = await import("node:net");
    const { PLAZO_POR_INTENTO_DE_CONEXION_MS } = await import("../src/instrumentation.js");

    expect(PLAZO_POR_INTENTO_DE_CONEXION_MS).toBe(2000);
    expect(getDefaultAutoSelectFamilyAttemptTimeout()).toBe(2000);
  });
});
