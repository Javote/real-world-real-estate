import "dotenv/config";

import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { context } from "@opentelemetry/api";
import { createAddHookMessageChannel } from "import-in-the-middle";
import { register } from "import-in-the-middle/register-hooks.mjs";
import { entorno } from "./platform/config.js";

export function initSentry(): void {
  const { SENTRY_DSN, NODE_ENV } = entorno();
  if (SENTRY_DSN) {
    Sentry.init({
      dsn: SENTRY_DSN,
      environment: NODE_ENV,
      tracesSampleRate: 0,
      sendDefaultPii: false,
      skipOpenTelemetrySetup: true,
      registerEsmLoaderHooks: false,
      // Sin las de rendimiento, que son de librerías que no usamos. La de Express queda solo para la
      // ruta del error (`transaction`): los spans de middleware ya los pone OTel.
      defaultIntegrations: [
        ...Sentry.getDefaultIntegrationsWithoutPerformance(),
        Sentry.expressIntegration({ ignoreLayersType: ["middleware", "router"] })
      ]
    });
    // Con `skipOpenTelemetrySetup` nadie instala el context manager de Sentry, y sin él todas las
    // requests comparten un isolation scope: cada error salía con la request de la primera.
    context.disable();
    context.setGlobalContextManager(new Sentry.SentryContextManager().enable());
    console.log("[instrumentation] Sentry activo");
  } else {
    console.log("[instrumentation] SENTRY_DSN ausente — Sentry apagado");
  }
}

interface Exportador {
  export: (
    datos: unknown,
    alTerminar: (resultado: { code: number; error?: unknown }) => void
  ) => void;
}

/** El error de un envío, con lo que trae adentro: un `AggregateError` dice solo su nombre. */
export function detalleDelError(error: unknown): string {
  if (error instanceof AggregateError) {
    return `AggregateError [${error.errors.map(detalleDelError).join(" | ")}]`;
  }
  if (!(error instanceof Error)) return String(error);
  const { code, address, port } = error as Error & {
    code?: unknown;
    address?: unknown;
    port?: unknown;
  };
  return [`${error.name}:`, error.message, code, address, port]
    .filter((parte) => parte !== undefined)
    .join(" ");
}

// El SDK convierte el error de un envío en `new Error(\`… (error ${error})\`)` y se pierde todo
// menos el nombre: el detalle se escribe acá, antes de pasárselo.
export function conDetalleDeFallas<T extends Exportador>(exportador: T, que: string): T {
  const exportar = exportador.export.bind(exportador);
  exportador.export = (datos, alTerminar) =>
    exportar(datos, (resultado) => {
      if (resultado.error !== undefined) {
        console.error(`[otel] falló el envío de ${que}: ${detalleDelError(resultado.error)}`);
      }
      alTerminar(resultado);
    });
  return exportador;
}

interface DependenciasOtel {
  NodeSDK: new (config: unknown) => { start: () => void; shutdown: () => Promise<void> };
  getNodeAutoInstrumentations: (config: unknown) => unknown;
  OTLPTraceExporter: new () => Exportador;
  OTLPMetricExporter: new () => Exportador;
  PeriodicExportingMetricReader: new (config: unknown) => unknown;
  defaultResource: () => { merge: (r: unknown) => unknown };
  resourceFromAttributes: (attrs: unknown) => unknown;
  ATTR_SERVICE_NAME: string;
  diag: { setLogger: (logger: unknown, level: unknown) => void };
  DiagConsoleLogger: new () => unknown;
  DiagLogLevel: { ERROR: unknown };
}

// En ESM, `--import` no alcanza: lo que importa el grafo ESM solo se instrumenta si el hook de
// `import-in-the-middle` está registrado antes de cargarlo. Uno solo, para OTel y para Sentry, que por
// eso arranca con `registerEsmLoaderHooks: false`. Va en este hilo: el de `module.register` corre en un
// worker y cada módulo del arranque paga una ida y vuelta.
function registrarHookEsm(): () => Promise<void> {
  const { registerOptions, waitForAllMessagesAcknowledged } = createAddHookMessageChannel();
  register(registerOptions.data);
  return waitForAllMessagesAcknowledged;
}

async function cargarDependenciasOtel(): Promise<DependenciasOtel> {
  const [sdkNode, auto, trazas, metricas, sdkMetricas, recursos, semconv, api] = await Promise.all([
    import("@opentelemetry/sdk-node"),
    import("@opentelemetry/auto-instrumentations-node"),
    import("@opentelemetry/exporter-trace-otlp-http"),
    import("@opentelemetry/exporter-metrics-otlp-http"),
    import("@opentelemetry/sdk-metrics"),
    import("@opentelemetry/resources"),
    import("@opentelemetry/semantic-conventions"),
    import("@opentelemetry/api")
  ]);
  return {
    NodeSDK: sdkNode.NodeSDK as DependenciasOtel["NodeSDK"],
    getNodeAutoInstrumentations:
      auto.getNodeAutoInstrumentations as DependenciasOtel["getNodeAutoInstrumentations"],
    OTLPTraceExporter: trazas.OTLPTraceExporter as DependenciasOtel["OTLPTraceExporter"],
    OTLPMetricExporter: metricas.OTLPMetricExporter as DependenciasOtel["OTLPMetricExporter"],
    PeriodicExportingMetricReader:
      sdkMetricas.PeriodicExportingMetricReader as DependenciasOtel["PeriodicExportingMetricReader"],
    defaultResource: recursos.defaultResource as DependenciasOtel["defaultResource"],
    resourceFromAttributes:
      recursos.resourceFromAttributes as DependenciasOtel["resourceFromAttributes"],
    ATTR_SERVICE_NAME: semconv.ATTR_SERVICE_NAME,
    diag: api.diag as DependenciasOtel["diag"],
    DiagConsoleLogger: api.DiagConsoleLogger,
    DiagLogLevel: api.DiagLogLevel
  };
}

export function initOpenTelemetry(deps: DependenciasOtel | undefined): void {
  if (entorno().OTEL_EXPORTER_OTLP_ENDPOINT && deps) {
    const {
      NodeSDK,
      getNodeAutoInstrumentations,
      OTLPTraceExporter,
      OTLPMetricExporter,
      PeriodicExportingMetricReader,
      defaultResource,
      resourceFromAttributes,
      ATTR_SERVICE_NAME,
      diag,
      DiagConsoleLogger,
      DiagLogLevel
    } = deps;

    diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.ERROR);

    const sdk = new NodeSDK({
      resource: defaultResource().merge(
        resourceFromAttributes({ [ATTR_SERVICE_NAME]: "propnexus-api" })
      ),
      traceExporter: conDetalleDeFallas(new OTLPTraceExporter(), "trazas"),
      metricReaders: [
        new PeriodicExportingMetricReader({
          exporter: conDetalleDeFallas(new OTLPMetricExporter(), "métricas")
        })
      ],
      instrumentations: [
        getNodeAutoInstrumentations({
          "@opentelemetry/instrumentation-fs": { enabled: false },
          "@opentelemetry/instrumentation-dns": { enabled: false },
          "@opentelemetry/instrumentation-net": { enabled: false },
          // Express 5 corre sobre `router`: con las dos, cada middleware sale dos veces y el
          // request pasa los 10 listeners de `close` (MaxListenersExceededWarning).
          "@opentelemetry/instrumentation-router": { enabled: false }
        })
      ]
    });

    sdk.start();
    console.log("[instrumentation] OpenTelemetry activo → Grafana Cloud");

    process.on("SIGTERM", () => {
      sdk.shutdown().catch(() => undefined);
    });
  } else {
    console.log("[instrumentation] OTEL_EXPORTER_OTLP_ENDPOINT ausente — OpenTelemetry apagado");
  }
}

// Render no sale por IPv6: de un host con las dos familias, solo conecta el intento IPv4, y con los
// 250 ms por intento de Node vencía mientras el arranque ocupa el proceso (el primer envío a Grafana).
export const PLAZO_POR_INTENTO_DE_CONEXION_MS = 2000;
setDefaultAutoSelectFamilyAttemptTimeout(PLAZO_POR_INTENTO_DE_CONEXION_MS);

const alArrancar = entorno();
const hookListo =
  alArrancar.SENTRY_DSN || alArrancar.OTEL_EXPORTER_OTLP_ENDPOINT ? registrarHookEsm() : undefined;
const dependenciasOtel = alArrancar.OTEL_EXPORTER_OTLP_ENDPOINT
  ? await cargarDependenciasOtel()
  : undefined;

initOpenTelemetry(dependenciasOtel);
await hookListo?.();

// Después de OTel: Sentry importa `node:http` al cargarse, y en ESM ese import solo queda instrumentado
// si el loader ya confirmó qué módulos envolver.
const Sentry = await import("@sentry/node");
initSentry();
await hookListo?.();

export { Sentry };
