import { createServer, type Server } from "node:net";

const RANGE_START = 20000;
const SLICE_SIZE = 500;
const SLICES = 25;

/**
 * Ports are drawn from 20000–32499, below the default automatic range Linux (32768–60999) and macOS
 * (49152–65535) hand out for a port-0 bind or an outgoing connection, so with those defaults no
 * such bind can take a drawn port before the test binds it. Each Vitest worker draws from its own
 * slice of 500 (`VITEST_POOL_ID` modulo 25, else the process id), walking forward from a random
 * start, so two workers of one run never draw the same port while pool ids stay at or below 25.
 * Two separate runs on one machine share slice numbers, so a port can still be taken between its
 * check and the test's bind.
 */
const poolId = Number(process.env.VITEST_POOL_ID);
const slice = (Number.isInteger(poolId) && poolId > 0 ? poolId : process.pid) % SLICES;
const sliceStart = RANGE_START + slice * SLICE_SIZE;
let cursor: number | undefined;

function bindOn(port: number, host: string): Promise<Server | undefined> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    const ipv6Only = host === "::";
    // Traffic to the wildcard probe must not delay releasing the port.
    if (ipv6Only) probe.on("connection", (socket) => socket.destroy());
    probe.once("error", (error: NodeJS.ErrnoException) =>
      error.code === "EADDRINUSE" ? resolve(undefined) : reject(error),
    );
    probe.listen({ port, host, ipv6Only }, () => resolve(probe));
  });
}

function release(probe: Server): Promise<void> {
  return new Promise((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve())),
  );
}

async function nextPort(taken: Set<number>, ipv6Loopback = false): Promise<number> {
  cursor ??= Math.floor(Math.random() * SLICE_SIZE);
  for (let tried = 0; tried < SLICE_SIZE; tried += 1) {
    const port = sliceStart + cursor;
    cursor = (cursor + 1) % SLICE_SIZE;
    if (taken.has(port)) continue;
    const ipv4 = await bindOn(port, "127.0.0.1");
    if (ipv4 === undefined) continue;
    try {
      if (ipv6Loopback) {
        const ipv6 = await bindOn(port, "::1");
        if (ipv6 === undefined) continue;
        await release(ipv6);
        // On macOS an IPv6 wildcard listener can coexist with a loopback listener.
        const wildcard = await bindOn(port, "::");
        if (wildcard === undefined) continue;
        await release(wildcard);
      }
      return port;
    } finally {
      await release(ipv4);
    }
  }
  throw new Error(`no free port left from ${sliceStart} to ${sliceStart + SLICE_SIZE - 1}`);
}

/** `count` distinct ports, free when checked and released before use: `WAITRON_HTTP_PORT` rejects `"0"`. */
export async function freePorts(count: number): Promise<number[]> {
  const ports: number[] = [];
  const taken = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    const port = await nextPort(taken);
    taken.add(port);
    ports.push(port);
  }
  return ports;
}

export async function freePort(): Promise<number> {
  const [port] = await freePorts(1);
  return port as number;
}

/** A released port checked on both loopbacks when a fixture dials both on the same number. */
export function freeDualLoopbackPort(): Promise<number> {
  return nextPort(new Set(), true);
}
