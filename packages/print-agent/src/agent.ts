import {
  BLUETOOTH_COMMAND_LIMIT,
  BLUETOOTH_FAILURE_REASONS,
  createClient,
  describeRejection,
  withholdPin,
  type AgentClient,
  type BluetoothCommand,
  type BluetoothCommandOutcome,
  type BluetoothFailureReason,
  type BluetoothState,
  type Failure,
  type JobOutcome,
  type PageHold,
  type PageJob,
  type PageJobOutcome,
  type Result,
  type WireJob,
} from "./client.js";
import type {
  AgentConfig,
  AgentStatus,
  DiscoveredDevice,
  Host,
  NetworkProbe,
  PairedBluetoothDevice,
} from "./host.js";
import { Router } from "./router.js";
import { printSendFailureCode } from "./transport.js";

/** Failed pulls and active discovery passes use this interval. */
export const POLL_INTERVAL_MS = 2_000;
const RESET_WINDOW_MS = 5 * 60_000;
const JOIN_RETRY_INTERVAL_MS = 30_000;
/** After a failed ask of its own box, an agent whose box, at its loopback address, answers as the
 * spare, or a halted one, asks again at most this often: two asks a minute against the enrol limit
 * of 30 a minute (`ENROL_RATE_MAX`, `apps/server/src/enrol-rate-limit.ts`), which every spare's
 * asks share on the main box. The first ask after a start, new settings or a halt goes at once. */
export const SELF_ENROL_RETRY_INTERVAL_MS = 30_000;
/** A third of the server's 60 s claim lease (`INVOICE_DELIVERY_LEASE_MS`,
 * `apps/server/src/invoice-delivery.ts`), so one renewal that does not get through leaves the claim
 * alive. */
export const PAGE_RENEW_INTERVAL_MS = 20_000;
/** How long a finished job waits for a renewal still out before reporting: above the client's
 * 3 s bound on one request (`DEFAULT_TIMEOUT_MS`). */
export const PAGE_RENEW_SETTLE_MS = 5_000;
export const PAGE_REPORT_GIVE_UP_MS = 120_000;
const DOCUMENT_UNAVAILABLE: PageJobOutcome = {
  status: "failed",
  failureCode: "document_unavailable",
};
const UNCERTAIN: PageJobOutcome = { status: "unknown", failureCode: "timeout" };
/** Failures in which the report may never have reached the server. */
const REPORT_RETRIED = new Set<Failure["kind"]>(["unreachable", "rate_limited", "pairing_closed"]);

/** `aliveAt`: the steady-clock reading when the claim was taken or last renewed. `hold`: the
 * printer's last reported hold, sent with the next renewal. */
interface HeldClaim {
  job: PageJob;
  aliveAt: number;
  hold: PageHold | null;
}

type PrintReport =
  | { page: true; job: PageJob; outcome: PageJobOutcome; aliveAt: number }
  | { page: false; id: string; outcome: JobOutcome; aliveAt: number };

export interface AgentOptions {
  host: Host;
  client?: AgentClient;
  intervalMs?: number;
  /** Steady-clock milliseconds for elapsed deadlines and intervals. */
  steady?: () => number;
}

export interface AgentSetupSnapshot {
  status: AgentStatus;
  config: AgentConfig | null;
  joined: boolean;
  outOfTouch: boolean;
  /** Wall-clock deadline for the setup countdown. */
  resetAt?: number;
}

export interface Agent {
  runOnce(): Promise<void>;
  start(): Promise<void>;
  stop(): void;
  configure(input: { serverUrl: string; name: string }): Promise<boolean>;
  beginNetworkReset(): Promise<boolean>;
  cancelNetworkReset(): Promise<boolean>;
  setupSnapshot(): Promise<AgentSetupSnapshot>;
  readonly status: AgentStatus;
}

function describe(failure: Failure): string {
  return "detail" in failure ? `${failure.kind}: ${failure.detail}` : failure.kind;
}

/**
 * `runOnce` turns whatever a tick throws into a status the host renders; a throw from that
 * handling itself (the host's logger or `status` callback, or a thrown value that cannot be turned
 * into a string) still escapes. An agent never pulls with an unapproved token (that reads as
 * `unauthorized` and halts it until setup supplies a new configuration or its own box enrols it).
 */
export function createAgent(opts: AgentOptions): Agent {
  const host = opts.host;
  const client = opts.client ?? createClient({ fetch: host.fetch });
  const intervalMs = opts.intervalMs ?? POLL_INTERVAL_MS;
  // This package imports no other workspace package, so it reads the steady clock itself.
  const steady = opts.steady ?? ((): number => performance.now());
  let router: Router | undefined;
  let approved = false;
  let halted = false;
  let selfEnrolAt = 0;
  let retryJoinAt: number | undefined;
  let running = false;
  let pullController: AbortController | undefined;
  // Set by stop() and cleared by start(): a job still out then reports, but nothing new is claimed.
  // Not `running`, which is false before start(), when runOnce() must still claim.
  let stopped = false;
  let outOfTouch = false;
  let resetDeadline: number | undefined;
  let operation = Promise.resolve();
  let wakePromise: Promise<void>;
  let wakeResolve: () => void;
  let discoveryUntil = 0;
  let networkProbes: { target: NetworkProbe; expiresAt: number }[] = [];
  let probeServer: string | undefined;
  let status: AgentStatus = { phase: "unconfigured", serverUrl: null, current: null };
  let lastPhaseLine = "";
  // In memory only: a restart forgets all of it, so a command the server sends again after one runs
  // again.
  let bluetoothOutcomes: BluetoothCommandOutcome[] = [];
  const executedBluetoothCommands = new Set<string>();
  let bluetoothQueue: BluetoothCommand[] = [];
  let bluetoothWorking = false;
  // A setup reset moves it on, so a command already running then has its outcome dropped.
  let bluetoothGeneration = 0;
  let lastPairedFailure: string | undefined;
  // At most one discovery pass at a time, even across a setup reset, which only drops its devices.
  let scanning = false;
  let scanGeneration = 0;
  let scanFound: DiscoveredDevice[] = [];
  let scanUnsent = false;
  let probing = false;
  let nextProbeAt = 0;
  let probeGeneration = 0;
  let probeFound: { device: DiscoveredDevice; expiresAt: number }[] = [];
  let nextScanAt = 0;
  // One claim loop at a time, with any number of A4 jobs out: the server hands out at most one job
  // per printer, so the agent keeps no lock of its own.
  let reportServer: { url: string; token: string } | undefined;
  let claiming = false;
  let claimAgain = false;
  let unsent: PrintReport[] = [];
  const busyPrinters = new Map<string, Promise<boolean>>();

  function wallDeadline(steadyDeadline: number): number {
    return host.now() + (steadyDeadline - steady());
  }

  function replaceWakeSignal(): void {
    wakePromise = new Promise((resolve) => {
      wakeResolve = resolve;
    });
  }

  function wake(): void {
    pullController?.abort();
    wakeResolve();
  }

  function exclusive<T>(body: () => Promise<T>): Promise<T> {
    const result = operation.then(body, body);
    operation = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  function isJoined(config: AgentConfig | null, token: string | null): boolean {
    return config !== null && token !== null && config.pendingVerificationNumber === undefined;
  }

  function resetRuntimeState(): void {
    reportServer = undefined;
    unsent = [];
    router = undefined;
    approved = false;
    halted = false;
    selfEnrolAt = 0;
    retryJoinAt = undefined;
    outOfTouch = false;
    resetDeadline = undefined;
    discoveryUntil = 0;
    networkProbes = [];
    probeServer = undefined;
    bluetoothOutcomes = [];
    executedBluetoothCommands.clear();
    bluetoothQueue = [];
    bluetoothGeneration += 1;
    scanFound = [];
    scanUnsent = false;
    probeFound = [];
    nextProbeAt = 0;
    probeGeneration += 1;
    scanGeneration += 1;
    nextScanAt = 0;
  }

  replaceWakeSignal();

  function report(next: Partial<AgentStatus> & { phase: AgentStatus["phase"] }): void {
    status = { ...status, ...next };
    const line = `${status.phase}@${status.current ?? "-"}`;
    if (line !== lastPhaseLine) {
      lastPhaseLine = line;
      host.log.info("phase", {
        phase: status.phase,
        current: status.current,
        error: status.lastError,
      });
    }
    host.status(status);
  }

  function routerFor(config: AgentConfig): Router {
    if (router === undefined || router.servers()[0]!.url !== new URL(config.serverUrl).origin) {
      router = new Router({
        configuredUrl: config.serverUrl,
        environment: config.environment,
        initialServers: config.servers,
        probe: client.probeNode,
        mainServer: client.mainServer,
      });
    }
    return router;
  }

  async function halt(config: AgentConfig, current: string): Promise<void> {
    halted = true;
    selfEnrolAt = steady();
    approved = false;
    outOfTouch = false;
    resetDeadline = undefined;
    await host.saveToken(null);
    if (config.pendingVerificationNumber !== undefined || config.previouslyDenied !== undefined) {
      await host.saveConfig({
        ...config,
        pendingVerificationNumber: undefined,
        previouslyDenied: undefined,
      });
    }
    report({
      phase: "unauthorized",
      serverUrl: config.serverUrl,
      current,
      verificationCode: undefined,
    });
  }

  /** True if the SEND failed (not the report delivery). */
  async function push(
    job: WireJob,
    token: string,
    current: string,
    aliveAt: number,
  ): Promise<boolean> {
    const held = { aliveAt };
    const finish = keepClaim(job.id, held, () => client.renewJob(current, token, job.id));
    let outcome: JobOutcome;
    let failed = false;
    try {
      const target = await host.resolve(job);
      await host.transport.send(target, job.payload);
      outcome = { status: "done" };
      if (reportServer?.token === token) status = { ...status, lastJobAt: host.now() };
    } catch (error) {
      const reason = printSendFailureCode(error);
      const diagnostic = job.invoiceClaim === undefined ? describeRejection(error) : undefined;
      outcome = {
        status: "failed",
        error: reason,
        ...(diagnostic === undefined ? {} : { diagnostic }),
      };
      if (reportServer?.token === token)
        status = { ...status, lastError: diagnostic ?? "transport_failed" };
      failed = true;
    } finally {
      await finish();
    }
    if (job.invoiceClaim !== undefined) outcome = { ...outcome, invoiceClaim: job.invoiceClaim };
    await sendReport(current, token, { page: false, id: job.id, outcome, aliveAt: held.aliveAt });
    return failed;
  }

  async function listPairedBluetooth(): Promise<PairedBluetoothDevice[] | undefined> {
    try {
      const paired = await host.pairedBluetooth();
      lastPairedFailure = undefined;
      return paired;
    } catch (error) {
      const message = describeRejection(error);
      if (message !== lastPairedFailure) {
        host.log.warn("paired bluetooth listing failed", { error: message });
      }
      lastPairedFailure = message;
      return undefined;
    }
  }

  async function runBluetoothCommand(command: BluetoothCommand): Promise<BluetoothCommandOutcome> {
    let ok = false;
    let error: string | undefined;
    let reason: BluetoothFailureReason | undefined;
    try {
      const result =
        command.kind === "pair"
          ? await host.pair(command.address, command.pin)
          : await host.forgetBluetooth(command.address);
      ok = result.ok === true;
      if (!ok && result.error !== undefined) error = describeRejection(result.error);
      if (!ok) reason = BLUETOOTH_FAILURE_REASONS.find((code) => code === result.reason);
    } catch (thrown) {
      error = describeRejection(thrown);
    }
    if (error !== undefined) error = withholdPin(error, command.pin);
    return {
      id: command.id,
      ok,
      ...(error === undefined ? {} : { error }),
      ...(reason === undefined ? {} : { reason }),
    };
  }

  /** The one background worker: runs queued commands one at a time, in arrival order, outside the
   * poll loop's lock, so a Pair never holds up a pull. */
  async function drainBluetoothCommands(): Promise<void> {
    bluetoothWorking = true;
    for (
      let command = bluetoothQueue.shift();
      command !== undefined;
      command = bluetoothQueue.shift()
    ) {
      const generation = bluetoothGeneration;
      if (busyPrinters.size) await Promise.all(busyPrinters.values());
      if (generation !== bluetoothGeneration) continue;
      const outcome = await runBluetoothCommand(command);
      if (generation === bluetoothGeneration) {
        bluetoothOutcomes = [...bluetoothOutcomes, outcome];
        wake();
      }
      if (!outcome.ok) {
        try {
          host.log.warn("bluetooth command failed", {
            id: command.id,
            kind: command.kind,
            address: command.address,
            error: outcome.error,
          });
        } catch {
          // Nothing awaits this worker, so a throw here would be an unhandled rejection.
        }
      }
    }
    bluetoothWorking = false;
  }

  /** An id is remembered before its command starts, so a resent id does not run again while it is
   * among the last `BLUETOOTH_COMMAND_LIMIT` taken since the last setup reset. A command arriving
   * while that many are already held (queued, running, or with an unsent outcome) is not remembered,
   * so the server's next resend of it is taken instead. */
  function acceptBluetoothCommands(commands: BluetoothCommand[]): void {
    for (const command of commands) {
      if (executedBluetoothCommands.has(command.id)) continue;
      const held = bluetoothQueue.length + (bluetoothWorking ? 1 : 0) + bluetoothOutcomes.length;
      if (held >= BLUETOOTH_COMMAND_LIMIT) break;
      executedBluetoothCommands.add(command.id);
      if (executedBluetoothCommands.size > BLUETOOTH_COMMAND_LIMIT) {
        executedBluetoothCommands.delete(executedBluetoothCommands.values().next().value!);
      }
      bluetoothQueue.push(command);
    }
    if (!bluetoothWorking && bluetoothQueue.length > 0) void drainBluetoothCommands();
  }

  async function classify(found: DiscoveredDevice[]): Promise<DiscoveredDevice[]> {
    if (host.markPagePrinters && found.some((device) => device.transport === "network_tcp")) {
      try {
        return await host.markPagePrinters(found);
      } catch (error) {
        host.log.warn("office-printer check failed", { error: describeRejection(error) });
      }
    }
    return found;
  }

  /** Scan and classification share a worker, so neither holds the job pull. */
  async function discover(): Promise<void> {
    scanning = true;
    const generation = scanGeneration;
    let found: DiscoveredDevice[] = [];
    try {
      nextScanAt = steady() + intervalMs;
      found = await classify(await host.scan(undefined, wallDeadline(discoveryUntil)));
      // An unanswered IPP-only queue cannot become a receipt printer.
      found = found.map((device) =>
        device.ippOnly === true && device.ipp !== undefined && device.office === undefined
          ? {
              ...device,
              office: {
                ...device.ipp,
                printable: false,
                reason: "invalid_reply",
                supportedFormats: [],
              },
            }
          : device,
      );
    } catch (error) {
      try {
        host.log.warn("scan failed", { error: describeRejection(error) });
      } catch {
        /* Nothing awaits this worker. */
      }
    } finally {
      scanning = false;
      if (generation === scanGeneration) {
        const changed = scanFound.length > 0 || found.length > 0;
        scanFound = found;
        scanUnsent = true;
        if (changed) wake();
      }
    }
  }

  async function checkAddresses(targets: typeof networkProbes): Promise<void> {
    probing = true;
    const generation = probeGeneration;
    try {
      nextProbeAt = steady() + intervalMs;
      const found = await classify(await host.probeNetwork(targets.map(({ target }) => target)));
      if (generation === probeGeneration) {
        probeFound = found.flatMap((device) => {
          const hit = targets.find(
            ({ target }) => target.host === device.host && target.port === device.port,
          );
          return hit === undefined ? [] : [{ device, expiresAt: hit.expiresAt }];
        });
      }
    } catch (error) {
      if (generation === probeGeneration) probeFound = [];
      try {
        host.log.warn("address probe failed", { error: describeRejection(error) });
      } catch {
        /* Nothing awaits this worker. */
      }
    } finally {
      probing = false;
    }
  }

  // A page job's log line carries at most the job's id and a failure's `kind`: a failure's `detail`
  // and a thrown message can carry a server's or a socket's own words.

  // Only an office page can be cancelled. A receipt write still reports its outcome after claim loss.
  function keepClaim(
    id: string,
    held: { aliveAt: number },
    renew: () => Promise<Result<void>>,
    lost?: AbortController,
  ) {
    let end!: () => void;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    let finished = false;
    const label = lost ? "page job" : "print job";
    async function loop() {
      for (;;) {
        await Promise.race([host.sleep(PAGE_RENEW_INTERVAL_MS), ended]);
        if (finished) return;
        const renewed = await renew();
        if (renewed.ok) held.aliveAt = steady();
        else if (renewed.failure.kind === "claim_lost") {
          lost?.abort();
          return;
        } else {
          host.log.warn(`${label} renewal failed`, { job: id, failure: renewed.failure.kind });
        }
      }
    }
    const renewing = loop().catch(() => {
      try {
        host.log.warn(`${label} renewal stopped`, { job: id });
      } catch {
        // A throw here would skip the report.
      }
    });
    return async () => {
      finished = true;
      end();
      await Promise.race([renewing, host.sleep(PAGE_RENEW_SETTLE_MS).catch(() => undefined)]);
    };
  }

  async function printClaimed(
    url: string,
    token: string,
    held: HeldClaim,
    printPage: NonNullable<typeof host.printPage>,
  ): Promise<PageJobOutcome> {
    const { job } = held;
    const lost = new AbortController();
    const finish = keepClaim(
      job.id,
      held,
      () => client.renewPageJob(url, token, job, held.hold),
      lost,
    );
    try {
      const document = await client.fetchPageDocument(url, token, job);
      // A claim lost before printing prints nothing, so the printer was never sent anything.
      if (!document.ok || lost.signal.aborted) return DOCUMENT_UNAVAILABLE;
      const { host: printerHost, port, resourcePath } = job.printer;
      try {
        return await printPage(
          { host: printerHost, port, resourcePath },
          document.value,
          job.printer.documentFormat,
          job.printer.media,
          lost.signal,
          (hold) => {
            held.hold = hold;
          },
        );
      } catch {
        return UNCERTAIN;
      }
    } finally {
      await finish();
    }
  }

  async function sendReport(url: string, token: string, item: PrintReport): Promise<void> {
    const sent = item.page
      ? await client.reportPageJob(url, token, item.job, item.outcome)
      : await client.report(url, token, item.id, item.outcome);
    if (sent.ok) return;
    const retry = REPORT_RETRIED.has(sent.failure.kind);
    if (retry && reportServer?.token === token) unsent.push(item);
    if (item.page) {
      host.log.warn(retry ? "page job report dropped" : "page job report refused", {
        job: item.job.id,
        failure: sent.failure.kind,
      });
    } else {
      host.log.warn(retry ? "report kept for retry" : "report refused", {
        job: item.id,
        failure: sent.failure,
      });
    }
  }

  async function resendReports(url: string, token: string): Promise<void> {
    for (const item of unsent.splice(0)) {
      if (steady() - item.aliveAt > PAGE_REPORT_GIVE_UP_MS) {
        if (item.page) host.log.warn("page job report abandoned", { delivery: item.job.id });
        else host.log.warn("report abandoned", { job: item.id });
      } else {
        await sendReport(url, token, item);
      }
    }
  }

  /** Nothing awaits a job, so it ends by waking the claim loop, whatever happened to it. */
  async function runPageJob(
    url: string,
    token: string,
    held: HeldClaim,
    printPage: NonNullable<typeof host.printPage>,
  ): Promise<void> {
    try {
      const outcome = await printClaimed(url, token, held, printPage);
      await sendReport(url, token, { page: true, job: held.job, aliveAt: held.aliveAt, outcome });
    } catch {
      try {
        host.log.error("page job failed", { job: held.job.id });
      } catch {
        // A throw here would be an unhandled rejection.
      }
    } finally {
      void claimPageJobs(false);
    }
  }

  /** Claims until the server has none, starting each job without waiting for it. A call while the
   * loop runs makes it claim once more after the server's "none", unless the call is a pull's,
   * whose job the running loop is already doing. */
  async function claimPageJobs(fromPull: boolean): Promise<void> {
    const printPage = host.printPage?.bind(host);
    if (printPage === undefined || reportServer === undefined) return;
    if (claiming) {
      if (!fromPull) claimAgain = true;
      return;
    }
    claiming = true;
    const { url, token } = reportServer;
    try {
      do {
        claimAgain = false;
        while (!stopped) {
          const claimed = await client.claimPageJob(url, token);
          if (!claimed.ok || claimed.value === null) break;
          const job = claimed.value;
          unsent = unsent.filter((item) => !item.page || item.job.id !== job.id);
          void runPageJob(url, token, { job, aliveAt: steady(), hold: null }, printPage);
        }
      } while (claimAgain);
    } catch {
      try {
        host.log.error("page job runner failed");
      } catch {
        // Nothing awaits this runner, so a throw here would be an unhandled rejection.
      }
    } finally {
      claiming = false;
    }
  }

  /** Returns true when the loop can pull again without backing off. */
  async function tick(): Promise<boolean> {
    // The loop, not the host, holds the live config, so a later merge never clobbers an earlier
    // one.
    let config = await host.config();
    if (config === null) {
      report({ phase: "unconfigured", serverUrl: null, current: null });
      return false;
    }
    if (resetDeadline !== undefined && outOfTouch && steady() >= resetDeadline) {
      await host.saveToken(null);
      config = {
        ...config,
        servers: undefined,
        pendingVerificationNumber: undefined,
        previouslyDenied: undefined,
      };
      await host.saveConfig(config);
      resetRuntimeState();
      report({
        phase: "unconfigured",
        serverUrl: config.serverUrl,
        current: null,
        verificationCode: undefined,
        lastError: undefined,
      });
      return false;
    }
    // Self-enrol sits BEFORE the `anyAccepting` gate ON PURPOSE: an agent on the main box must
    // enrol even while its server briefly does not accept, and a spare's own server never accepts.
    // A LITERAL loopback origin, not config.serverUrl.
    let askedSelf = false;
    if ((await host.token()) === null) {
      // While the wait runs, nothing below runs either, so a knock only ever follows a self-enrol
      // ask made in the same round.
      if (steady() < selfEnrolAt) {
        if (halted) report({ phase: "unauthorized", serverUrl: config.serverUrl });
        return false;
      }
      const loopback = new URL(config.serverUrl);
      loopback.hostname = "127.0.0.1";
      const self = await client.enrolSelf(loopback.origin, config.name);
      if (self.ok) {
        if (
          config.pendingVerificationNumber !== undefined ||
          config.previouslyDenied !== undefined
        ) {
          await host.saveConfig({
            ...config,
            pendingVerificationNumber: undefined,
            previouslyDenied: undefined,
          });
        }
        await host.saveToken(self.value.token);
        retryJoinAt = undefined;
        halted = false;
        approved = true;
        outOfTouch = false;
        resetDeadline = undefined;
        report({ phase: "running", serverUrl: config.serverUrl, current: loopback.origin });
        return false;
      }
      if (halted) selfEnrolAt = steady() + SELF_ENROL_RETRY_INTERVAL_MS;
      else askedSelf = true;
    }
    if (halted) {
      report({ phase: "unauthorized", serverUrl: config.serverUrl });
      return false;
    }

    const r = routerFor(config);
    const round = await r.probe();
    // Besides a halted agent (above), a failed ask waits only when this round's probe found our own
    // loopback box serving as the spare: its server asks the main box for us, against the main
    // box's limit. Anywhere else the next round asks again, so a main box whose server is still
    // starting self-enrols on the round its server first answers.
    if (askedSelf && round.configuredIsSpare) selfEnrolAt = steady() + SELF_ENROL_RETRY_INTERVAL_MS;
    if (config.environment === undefined && r.environment !== undefined) {
      config = { ...config, environment: r.environment };
      await host.saveConfig(config);
    }
    const current = r.current;

    // A server in a DIFFERENT environment must never be sent the token (CLAUDE.md §5).
    if (!round.anyAccepting) {
      outOfTouch = true;
      if (round.configuredIsSpare) {
        report({
          phase: "spare_box",
          serverUrl: config.serverUrl,
          current,
          lastError: undefined,
        });
        return false;
      }
      report({
        phase: "unreachable",
        serverUrl: config.serverUrl,
        current,
        lastError: `no accepting primary in environment ${r.environment ?? "unknown"}`,
      });
      return false;
    }

    let token = await host.token();
    if (token === null) {
      // Its own box vouches for it at the self-enrol step above; a knock would wait on a manager.
      if (round.configuredIsSpare) {
        report({ phase: "spare_box", serverUrl: config.serverUrl, current, lastError: undefined });
        return false;
      }
      if (retryJoinAt !== undefined && steady() < retryJoinAt) return false;
      if (retryJoinAt !== undefined || config.previouslyDenied)
        retryJoinAt = steady() + JOIN_RETRY_INTERVAL_MS;
      const joined = config.previouslyDenied
        ? await client.join(current, config.name, true)
        : await client.join(current, config.name);
      if (!joined.ok) {
        if (joined.failure.kind === "pairing_closed") {
          report({ phase: "pairing_closed", serverUrl: config.serverUrl, current });
        } else {
          report({
            phase: "unreachable",
            serverUrl: config.serverUrl,
            current,
            lastError: describe(joined.failure),
          });
        }
        return false;
      }
      // The only surviving copy, after a restart, of the code the admin must match.
      config = { ...config, pendingVerificationNumber: joined.value.verificationNumber };
      await host.saveConfig(config);
      token = joined.value.token;
      await host.saveToken(token);
      retryJoinAt = undefined;
      approved = false;
      report({
        phase: "pending",
        serverUrl: config.serverUrl,
        current,
        verificationCode: joined.value.verificationNumber,
      });
      return false;
    }

    if (!approved) {
      const s = await client.joinStatus(current, token);
      if (!s.ok) {
        report({
          phase: "unreachable",
          serverUrl: config.serverUrl,
          current,
          lastError: describe(s.failure),
        });
        return false;
      }
      if (s.value === "pending") {
        report({
          phase: "pending",
          serverUrl: config.serverUrl,
          current,
          verificationCode: config.pendingVerificationNumber,
        });
        return false;
      }
      if (s.value !== "approved") {
        if (s.value === "revoked" || config.pendingVerificationNumber === undefined) {
          await halt(config, current);
          return false;
        }
        retryJoinAt = steady() + JOIN_RETRY_INTERVAL_MS;
        if (s.value === "denied" && !config.previouslyDenied) {
          config = { ...config, previouslyDenied: true };
          await host.saveConfig(config);
        }
        await host.saveToken(null);
        await host.saveConfig({ ...config, pendingVerificationNumber: undefined });
        report({
          phase: "pairing_closed",
          serverUrl: config.serverUrl,
          current,
          verificationCode: undefined,
          lastError: undefined,
        });
        return false;
      }
      approved = true;
      if (config.pendingVerificationNumber !== undefined || config.previouslyDenied !== undefined) {
        config = { ...config, pendingVerificationNumber: undefined, previouslyDenied: undefined };
        await host.saveConfig(config);
      }
    }

    if (reportServer?.token !== token) {
      reportServer = undefined;
      unsent = [];
    }
    // A report lost during inventory gets its retry before this printer becomes eligible again.
    const busyPrinterIds = [...busyPrinters.keys()];
    if (unsent.length) await resendReports(current, token);
    // Taken before the paired listing starts, so every outcome this pull sends finished before its
    // paired list was read: the server clears an unpaired device before recording that list.
    const sentOutcomes = bluetoothOutcomes;
    // Started before `visibleDevices`, and awaited after it, so the host's paired-device listing is
    // already running when the visible-device read wants one and can be shared.
    const activePull = running ? new AbortController() : undefined;
    pullController = activePull;
    const pairedListing = listPairedBluetooth();
    const visible = await host.visibleDevices();
    const pairedBluetooth = await pairedListing;
    if (current !== probeServer) {
      probeServer = current;
      networkProbes = [];
      probeFound = [];
      nextProbeAt = 0;
      probeGeneration += 1;
    }
    const now = steady();
    const discoveryOpen = now < discoveryUntil;
    if (!discoveryOpen && !scanUnsent) scanFound = [];
    const sentScan = scanFound;
    const scanned = discoveryOpen || scanUnsent ? [...sentScan] : [];
    if (discoveryOpen && !scanning && (!running || now >= nextScanAt)) void discover();
    const targets = networkProbes.filter(({ expiresAt }) => now < expiresAt);
    for (const { device, expiresAt } of probeFound) {
      if (
        now < expiresAt &&
        !scanned.some(
          (d) => d.transport === "network_tcp" && d.host === device.host && d.port === device.port,
        )
      )
        scanned.push(device);
    }
    if (targets.length && !probing && (!running || now >= nextProbeAt))
      void checkAddresses(targets);
    const hostname = host.hostname?.();
    const setupUrl = host.setupUrl?.();
    const setupPort = host.setupPort?.();
    const bluetooth = bluetoothState(host.bluetoothAvailability?.());
    const inventory = {
      ...(busyPrinterIds.length ? { busyPrinterIds } : {}),
      visible,
      scanned,
      ...(pairedBluetooth === undefined ? {} : { pairedBluetooth }),
      bluetoothOutcomes: sentOutcomes,
      ...(hostname === undefined ? {} : { host: hostname }),
      ...(setupUrl === undefined ? {} : { setupUrl }),
      ...(setupPort === undefined ? {} : { setupPort }),
      ...(bluetooth === undefined ? {} : { bluetooth }),
    };
    const pulled = activePull
      ? await client.pullJobs(current, token, inventory, activePull.signal)
      : await client.pullJobs(current, token, inventory);
    if (pullController === activePull) pullController = undefined;
    if (!pulled.ok && activePull?.signal.aborted) return true;
    if (!pulled.ok) {
      if (pulled.failure.kind === "unauthorized") {
        await halt(config, current);
      } else {
        outOfTouch = true;
        report({
          phase: "unreachable",
          serverUrl: config.serverUrl,
          current,
          lastError: describe(pulled.failure),
        });
      }
      return false;
    }
    outOfTouch = false;
    resetDeadline = undefined;
    bluetoothOutcomes = bluetoothOutcomes.filter((outcome) => !sentOutcomes.includes(outcome));
    if (scanFound === sentScan) scanUnsent = false;
    r.merge(pulled.value.servers);
    const servers = r
      .servers()
      .slice(1)
      .map(({ url, nodeId }) => (nodeId === undefined ? { url } : { url, nodeId }));
    if (JSON.stringify(servers) !== JSON.stringify(config.servers ?? [])) {
      config = { ...config, servers };
      await host.saveConfig(config);
    }
    const receivedAt = steady();
    discoveryUntil = receivedAt + (pulled.value.discoveryExpiresInMs ?? 0);
    networkProbes = (pulled.value.networkProbes ?? []).map((target) => ({
      target,
      expiresAt: receivedAt + target.expiresInMs,
    }));
    probeServer = current;
    reportServer = { url: current, token };
    void claimPageJobs(true);
    const sends = pulled.value.jobs.map((job) => {
      // A failure from an earlier attempt could otherwise fail this new claim.
      unsent = unsent.filter((item) => item.page || item.id !== job.id);
      const work = push(job, token, current, receivedAt)
        .catch((error: unknown) => {
          host.log.error("print job failed", { error: describeRejection(error) });
          return true;
        })
        .finally(() => {
          busyPrinters.delete(job.printerId);
          // A pull may already have claimed a drawer. Only interrupt the local sleep.
          wakeResolve();
          if (reportServer?.token === token) host.status(status);
        });
      busyPrinters.set(job.printerId, work);
      return work;
    });
    acceptBluetoothCommands(pulled.value.bluetoothCommands ?? []);
    const anyFailed = !running && (await Promise.all(sends)).some(Boolean);
    report({
      phase: "running",
      serverUrl: config.serverUrl,
      current,
      verificationCode: undefined,
      ...(anyFailed || busyPrinterIds.length ? {} : { lastError: undefined }),
    });
    return sends.length > 0 || busyPrinterIds.length === 0;
  }

  async function runOnce(): Promise<boolean> {
    try {
      return await tick();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      host.log.error("tick failed", { error: message });
      report({ phase: "unreachable", lastError: message });
      return false;
    }
  }

  const runSerialized = () => exclusive(runOnce);

  return {
    get status() {
      return status;
    },
    async runOnce() {
      await runSerialized();
    },
    async start() {
      running = true;
      stopped = false;
      while (running) {
        const busy = await runSerialized();
        if (!running) break;
        if (!busy) {
          await Promise.race([host.sleep(intervalMs), wakePromise]);
          replaceWakeSignal();
        }
      }
      await Promise.all(busyPrinters.values());
    },
    stop() {
      running = false;
      stopped = true;
      wake();
    },
    configure(input) {
      return exclusive(async () => {
        const config = await host.config();
        const token = await host.token();
        if (isJoined(config, token)) return false;
        await host.saveToken(null);
        await host.saveConfig({ serverUrl: input.serverUrl, name: input.name });
        resetRuntimeState();
        report({
          phase: "unconfigured",
          serverUrl: input.serverUrl,
          current: null,
          verificationCode: undefined,
          lastError: undefined,
        });
        wake();
        return true;
      });
    },
    beginNetworkReset() {
      wake();
      return exclusive(async () => {
        const config = await host.config();
        const token = await host.token();
        // The round this waited behind may have found the spare, which the page no longer offers a
        // reset on.
        if (!isJoined(config, token) || !outOfTouch || status.phase === "spare_box") return false;
        resetDeadline ??= steady() + RESET_WINDOW_MS;
        wake();
        return true;
      });
    },
    cancelNetworkReset() {
      wake();
      return exclusive(async () => {
        const config = await host.config();
        const token = await host.token();
        if (!isJoined(config, token) || resetDeadline === undefined) return false;
        resetDeadline = undefined;
        return true;
      });
    },
    async setupSnapshot() {
      const config = await host.config();
      const token = await host.token();
      return {
        status: { ...status },
        config,
        joined: isJoined(config, token),
        outOfTouch,
        ...(resetDeadline === undefined ? {} : { resetAt: wallDeadline(resetDeadline) }),
      };
    },
  };
}

/** Rebuilt rather than passed on, so a host's own failure text never reaches the server. */
function bluetoothState(state: BluetoothState | undefined): BluetoothState | undefined {
  if (state === undefined) return undefined;
  return state.available ? { available: true } : { available: false, reason: state.reason };
}
