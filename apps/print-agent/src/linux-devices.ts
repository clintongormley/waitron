import dgram from "node:dgram";
import { connectTcp } from "./tcp-probe.js";
import { networkInterfaces } from "node:os";
import {
  type BluetoothCommandResult,
  type DiscoveredDevice,
  type Host,
  type HostLog,
  type PairResult,
  type PairedBluetoothDevice,
  type PrinterTarget,
  type VisibleDevice,
  type WireJob,
  PrintSendError,
  isBluetoothAddress,
} from "@waitron/print-agent";
import { type BluetoothDevice, type BluetoothHost, createBluetoothctlHost } from "./bluetooth.js";
import { runBluetoothctl } from "./bluetooth-command.js";
import {
  type BluetoothAvailability,
  classifyBluetoothFailure,
  sameAvailability,
} from "./bluetooth-availability.js";
import { IPP_SERVICE, PDL_SERVICE, parsePdlResponse } from "./network.js";
import { SWEEP_PORT, mergeDiscovered, sweepCandidates, sweepPort } from "./sweep.js";
import { type UsbPrinter, readUsbPrinters } from "./usb.js";

export interface LinuxDeviceOptions {
  sysfsRoot?: string;
  devRoot?: string;
  bluetooth?: BluetoothHost;
  scanNetwork?: (steadyDeadline?: number) => Promise<DiscoveredDevice[]>;
  networkScanDeps?: Omit<NetworkScanDeps, "steady">;
  /** A paired report's deadline: the wait for its devices' kinds gets only what the listing left of
   * it. With the default `bluetooth` it also kills a paired listing, and an `info` the report
   * starts, that BlueZ has not answered. */
  bluetoothListTimeoutMs?: number;
  log?: HostLog;
  /** Wall clock, for the network scan's deadline only. */
  now?: () => number;
  /** Steady-clock milliseconds for Bluetooth waits and the network sweep. */
  steady?: () => number;
}

/** An unavailable Bluetooth side is asked again this often rather than on every poll, because the
 * listing runs before each job pull and a BlueZ that never answers holds it until it is killed. */
export const BLUETOOTH_RECHECK_MS = 30_000;
/** How often the process asks `checkBluetooth()`; the check itself decides whether to list. */
export const BLUETOOTH_CHECK_TICK_MS = 5_000;
const LIST_TIMEOUT_MS = 3_000;
/** A Bluetooth job is resolved against a paired listing started this recently rather than a new
 * one, so a pull's jobs do not each wait on BlueZ. A printer unpaired outside this agent within that
 * time still resolves as attached. */
export const PAIRED_REUSE_MS = 10_000;

type LocalDevice = VisibleDevice & { devicePath: string };

export type LinuxDevices = Pick<
  Host,
  "visibleDevices" | "scan" | "pair" | "pairedBluetooth" | "forgetBluetooth" | "resolve"
> &
  Pick<BluetoothStatusSource, "bluetoothAvailability">;

export interface BluetoothStatusSource {
  /** Undefined until the first check. */
  bluetoothAvailability(): BluetoothAvailability | undefined;
  /** Lists paired devices only when no listing has started in the last `BLUETOOTH_RECHECK_MS`, so
   * running it on a timer beside the job poll adds no listing while the poll is listing. */
  checkBluetooth(): Promise<void>;
}

export function createLinuxDevices(
  opts: LinuxDeviceOptions = {},
): LinuxDevices & BluetoothStatusSource {
  const sysfsRoot = opts.sysfsRoot ?? "/sys";
  const listTimeoutMs = opts.bluetoothListTimeoutMs ?? LIST_TIMEOUT_MS;
  // `/dev` is a SIBLING of `/sys`: deriving it from sysfsRoot would open `/sys/dev/usb/lp0`.
  const devRoot = opts.devRoot ?? "/dev";
  const bluetooth =
    opts.bluetooth ??
    createBluetoothctlHost({
      run: runBluetoothctl,
      listTimeoutMs,
      ...(opts.log !== undefined ? { log: opts.log } : {}),
    });
  const now = opts.now ?? Date.now;
  // This app does not depend on `@waitron/shared`, so it reads the steady clock itself.
  const steadyNow = opts.steady ?? ((): number => performance.now());
  const scanNetworkImpl =
    opts.scanNetwork ??
    ((steadyDeadline?: number) =>
      scanNetwork(steadyDeadline, { ...opts.networkScanDeps, steady: steadyNow }));
  let availability: BluetoothAvailability | undefined;
  let listedAt = -Infinity;
  let listing: Promise<BluetoothDevice[]> | undefined;
  let listingForgets = 0;
  let recentPaired:
    { startedAt: number; forgetsBefore: number; devices: BluetoothDevice[] } | undefined;
  let forgets = 0;
  let lastScanFailure: string | undefined;

  const record = (next: BluetoothAvailability): void => {
    const changed = availability === undefined || !sameAvailability(availability, next);
    availability = next;
    if (!changed) return;
    if (next.available) opts.log?.info("bluetooth available");
    else opts.log?.warn("bluetooth unavailable", { reason: next.reason, error: next.detail });
  };

  const listPaired = async (): Promise<BluetoothDevice[]> => {
    const startedAt = steadyNow();
    const forgetsBefore = forgets;
    listedAt = startedAt;
    try {
      const paired = await bluetooth.paired();
      record({ available: true });
      recentPaired = { startedAt, forgetsBefore, devices: paired };
      return paired;
    } catch (error) {
      recentPaired = undefined;
      record(classifyBluetoothFailure(error));
      throw error;
    }
  };
  // One listing at a time: the timer's check and the job poll share one already running.
  const sharedListing = (): Promise<BluetoothDevice[]> => {
    if (listing !== undefined && listingForgets !== forgets)
      return listing.catch(() => {}).then(() => sharedListing());
    if (listing === undefined) {
      listingForgets = forgets;
      listing = listPaired().finally(() => {
        listing = undefined;
      });
    }
    return listing;
  };
  const recheckDue = (): boolean => steadyNow() - listedAt >= BLUETOOTH_RECHECK_MS;

  const usb = (): Promise<UsbPrinter[]> => readUsbPrinters(sysfsRoot, devRoot);

  const toLocal = (paired: BluetoothDevice[]): LocalDevice[] =>
    paired
      .filter((d) => isBluetoothAddress(d.mac))
      .map((d) => ({
        transport: "bluetooth",
        localKey: d.mac,
        ...(d.name !== undefined ? { model: d.name } : {}),
        devicePath: d.mac,
      }));
  // A listing that started before a forget finished may still hold the forgotten printer, and one
  // that started before a pairing may lack the new one, so a job the recent listing cannot serve
  // runs a listing of its own rather than joining one already running.
  const pairedFor = async (mac: string | null): Promise<LocalDevice[]> => {
    const recent = recentPaired;
    const reusable =
      recent !== undefined &&
      recent.forgetsBefore === forgets &&
      steadyNow() - recent.startedAt < PAIRED_REUSE_MS &&
      recent.devices.some((d) => d.mac === mac);
    return toLocal(reusable ? recent.devices : await listPaired());
  };

  const dropPath = (d: LocalDevice): VisibleDevice => ({
    transport: d.transport,
    localKey: d.localKey,
    ...(d.make !== undefined ? { make: d.make } : {}),
    ...(d.model !== undefined ? { model: d.model } : {}),
  });

  return {
    bluetoothAvailability: () => availability,

    async checkBluetooth(): Promise<void> {
      if (listing !== undefined || recheckDue()) await sharedListing().catch(() => []);
    },

    async visibleDevices(): Promise<VisibleDevice[]> {
      // Joined before the USB read, so a listing `pairedBluetooth()` just started is shared rather
      // than finishing during the read and being run again. A Bluetooth failure must never
      // suppress the USB inventory.
      const listing =
        availability?.available === false && !recheckDue()
          ? Promise.resolve([])
          : sharedListing().catch(() => []);
      const usbDevices = (await usb()).map(dropPath);
      const paired = await listing;
      const btDevices = toLocal(paired).map(dropPath);
      return [...usbDevices, ...btDevices];
    },

    async scan(kinds?, deadline?): Promise<DiscoveredDevice[]> {
      const wanted = new Set(kinds ?? (["usb", "network_tcp", "bluetooth"] as const));
      const steadyDeadline =
        deadline !== undefined && wanted.has("network_tcp")
          ? steadyNow() + (deadline - now())
          : undefined;
      const found: DiscoveredDevice[] = [];
      if (wanted.has("usb")) {
        for (const u of await usb()) {
          found.push({
            transport: "usb",
            localKey: u.localKey,
            ...(u.make !== undefined ? { make: u.make } : {}),
            ...(u.model !== undefined ? { model: u.model } : {}),
          });
        }
      }
      if (wanted.has("network_tcp")) found.push(...(await scanNetworkImpl(steadyDeadline)));
      if (wanted.has("bluetooth")) {
        try {
          found.push(...(await bluetooth.scan()));
          lastScanFailure = undefined;
        } catch (error) {
          const failure = { error: error instanceof Error ? error.message : String(error) };
          const key = JSON.stringify(failure);
          if (key !== lastScanFailure) opts.log?.warn("bluetooth scan failed", failure);
          lastScanFailure = key;
        }
      }
      return found;
    },

    pair(mac, pin): Promise<PairResult> {
      return bluetooth.pair(mac, pin);
    },

    async pairedBluetooth(): Promise<PairedBluetoothDevice[]> {
      const known = availability;
      if (known?.available === false && !recheckDue()) throw new Error(known.detail);
      // Runs before every job pull, so the listing and the kinds together get one deadline.
      const startedAt = steadyNow();
      const listed = await sharedListing();
      const left = Math.max(0, listTimeoutMs - (steadyNow() - startedAt));
      const kinds = await bluetooth
        .printerKinds(listed.map((d) => d.mac).filter(isBluetoothAddress), left)
        .catch((error: unknown) => {
          opts.log?.warn("paired bluetooth kinds failed", {
            error: error instanceof Error ? error.message : String(error),
          });
          return new Map<string, boolean>();
        });
      return listed.map((d) => {
        const printerLike = kinds.get(d.mac);
        return {
          localKey: d.mac,
          ...(d.name !== undefined ? { name: d.name } : {}),
          ...(printerLike !== undefined ? { printerLike } : {}),
        };
      });
    },

    async forgetBluetooth(mac): Promise<BluetoothCommandResult> {
      try {
        return await bluetooth.forget(mac);
      } finally {
        forgets += 1;
      }
    },

    async resolve(job: WireJob): Promise<PrinterTarget> {
      if (job.transport === "network_tcp") {
        return {
          id: job.printerId,
          transport: job.transport,
          host: job.host,
          port: job.port,
          devicePath: null,
        };
      }
      // Only the matching transport's list is consulted, so a USB job never reaches the radio.
      const local: LocalDevice[] = await (job.transport === "bluetooth"
        ? pairedFor(job.localKey)
        : usb());
      const match = local.find((d) => d.localKey === job.localKey);
      if (match === undefined) {
        throw new PrintSendError(
          "print_job.could_not_connect",
          new Error(`device ${job.localKey} not attached`),
        );
      }
      return {
        id: job.printerId,
        transport: job.transport,
        host: null,
        port: null,
        devicePath: match.devicePath,
      };
    },
  };
}

/** A minimal mDNS query with one PTR/IN question for the PDL service and one for IPP. */
export function buildPdlQuery(): Buffer {
  const header = Buffer.alloc(12);
  const services = [PDL_SERVICE, IPP_SERVICE];
  header.writeUInt16BE(services.length, 4);
  const parts: Buffer[] = [header];
  for (const service of services) {
    for (const label of service.split(".")) {
      const b = Buffer.from(label, "ascii");
      parts.push(Buffer.from([b.length]), b);
    }
    parts.push(Buffer.from([0])); // root
    parts.push(Buffer.from([0, 12, 0, 1])); // PTR, IN
  }
  return Buffer.concat(parts);
}

export interface NetworkScanDeps {
  interfaces?: typeof networkInterfaces;
  connect?: typeof connectTcp;
  mdns?: () => Promise<DiscoveredDevice[]>;
  steady?: () => number;
}

export async function scanNetwork(
  steadyDeadline?: number,
  deps: NetworkScanDeps = {},
): Promise<DiscoveredDevice[]> {
  const [announced, swept] = await Promise.all([
    (deps.mdns ?? liveMdnsScan)(),
    sweepPort({
      hosts: sweepCandidates({ interfaces: deps.interfaces ?? networkInterfaces }),
      port: SWEEP_PORT,
      connect: deps.connect ?? connectTcp,
      steadyDeadline,
      steady: deps.steady,
    }),
  ]);
  return mergeDiscovered(announced, swept);
}

/* v8 ignore start -- opens the mDNS socket; no radio or LAN in CI. */
function liveMdnsScan(windowMs = 1500): Promise<DiscoveredDevice[]> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    const heard: DiscoveredDevice[] = [];
    const done = (): void => {
      try {
        socket.close();
      } catch {
        /* already closed */
      }
      resolve(heard);
    };
    socket.on("message", (msg) => {
      heard.push(...parsePdlResponse(msg));
    });
    socket.on("error", done);
    socket.bind(() => {
      socket.send(buildPdlQuery(), 5353, "224.0.0.251");
      setTimeout(done, windowMs);
    });
  });
}
/* v8 ignore stop */
