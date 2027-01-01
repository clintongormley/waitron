import { PAGE_RENEW_INTERVAL_MS, PAGE_RENEW_SETTLE_MS } from "../agent.js";
import type {
  AgentConfig,
  AgentStatus,
  BluetoothCommandResult,
  DiscoveredDevice,
  Host,
  NetworkProbe,
  PagePrintOutcome,
  PageTarget,
  PairResult,
  PairedBluetoothDevice,
  TransportKind,
  VisibleDevice,
} from "../host.js";
import type { BluetoothState, PageFormat, PageHold, PageMedia, WireJob } from "../client.js";
import { FakeSink, type PrinterTarget, type Transport } from "../transport.js";

/** The default `fetch` rejects (unreachable); `resolve` maps a job's `localKey` straight to a device
 * path. */
export function fakeHost(
  overrides: Partial<{
    config: AgentConfig | null;
    token: string | null;
    transport: Transport;
    fetch: typeof fetch;
    visibleDevices: () => Promise<VisibleDevice[]>;
    scan: (kinds?: TransportKind[], deadline?: number) => Promise<DiscoveredDevice[]>;
    probeNetwork: (targets: NetworkProbe[]) => Promise<DiscoveredDevice[]>;
    markPagePrinters: (devices: DiscoveredDevice[]) => Promise<DiscoveredDevice[]>;
    resolve: (job: WireJob) => Promise<PrinterTarget>;
    pair: (mac: string, pin?: string) => Promise<PairResult>;
    pairedBluetooth: () => Promise<PairedBluetoothDevice[]>;
    bluetoothAvailability: () => BluetoothState | undefined;
    forgetBluetooth: (mac: string) => Promise<BluetoothCommandResult>;
    printPage: (
      target: PageTarget,
      bytes: Uint8Array,
      format: PageFormat,
      media: PageMedia,
      signal: AbortSignal,
      onHold: (hold: PageHold | null) => void,
    ) => Promise<PagePrintOutcome>;
    now: () => number;
    sleep: (ms: number) => Promise<void>;
  }> = {},
): Host & {
  statuses: AgentStatus[];
  logs: string[];
  sleeps: number[];
  /** The calls made to `visibleDevices`, `pair`, `pairedBluetooth` and `forgetBluetooth`, by name,
   * in call order. */
  calls: string[];
} {
  let config = overrides.config === undefined ? null : overrides.config;
  let token = overrides.token ?? null;
  let clock = 1_000;
  const statuses: AgentStatus[] = [];
  const logs: string[] = [];
  const sleeps: number[] = [];
  const calls: string[] = [];
  const recorded =
    <A extends unknown[], R>(name: string, body: (...args: A) => R) =>
    (...args: A): R => {
      calls.push(name);
      return body(...args);
    };
  const line = (level: string) => (msg: string, fields?: Record<string, unknown>) => {
    logs.push(`${level} ${msg}${fields ? " " + JSON.stringify(fields) : ""}`);
  };
  return {
    statuses,
    logs,
    sleeps,
    calls,
    config: async () => config,
    saveConfig: async (c) => {
      config = c;
    },
    token: async () => token,
    saveToken: async (t) => {
      token = t;
    },
    transport: overrides.transport ?? new FakeSink(),
    fetch:
      overrides.fetch ??
      (async () => {
        throw new Error("ECONNREFUSED");
      }),
    now: overrides.now ?? (() => (clock += 1)),
    sleep:
      overrides.sleep ??
      (async (ms) => {
        if (ms === PAGE_RENEW_INTERVAL_MS || ms === PAGE_RENEW_SETTLE_MS)
          return new Promise<void>(() => {});
        sleeps.push(ms);
      }),
    log: { info: line("info"), warn: line("warn"), error: line("error") },
    status: (s) => {
      statuses.push(s);
    },
    visibleDevices: recorded("visibleDevices", overrides.visibleDevices ?? (async () => [])),
    scan: overrides.scan ?? (async () => []),
    probeNetwork: overrides.probeNetwork ?? (async () => []),
    ...(overrides.markPagePrinters === undefined
      ? {}
      : { markPagePrinters: overrides.markPagePrinters }),
    resolve:
      overrides.resolve ??
      (async (job) => ({
        id: job.printerId,
        transport: job.transport,
        host: job.host,
        port: job.port,
        devicePath: job.localKey,
      })),
    pair: recorded(
      "pair",
      overrides.pair ?? (async () => ({ ok: false, error: "not implemented in fake host" })),
    ),
    pairedBluetooth: recorded("pairedBluetooth", overrides.pairedBluetooth ?? (async () => [])),
    forgetBluetooth: recorded(
      "forgetBluetooth",
      overrides.forgetBluetooth ??
        (async () => ({ ok: false, error: "not implemented in fake host" })),
    ),
    ...(overrides.printPage === undefined ? {} : { printPage: overrides.printPage }),
    ...(overrides.bluetoothAvailability === undefined
      ? {}
      : { bluetoothAvailability: overrides.bluetoothAvailability }),
  };
}
