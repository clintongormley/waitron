import { EventEmitter } from "node:events";
import { chmod, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FakeSink,
  NetworkTcpTransport,
  RoutingTransport,
  UsbTransport,
  isPrintSendFailureCode,
  printSendFailureCode,
} from "./transport.js";
import type { PrinterTarget, Transport } from "./transport.js";

function target(overrides: Partial<PrinterTarget>): PrinterTarget {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    transport: "network_tcp",
    host: null,
    port: null,
    devicePath: null,
    ...overrides,
  };
}

describe("isPrintSendFailureCode", () => {
  it.each([
    "print_job.could_not_connect",
    "print_job.connection_refused",
    "print_job.stopped_answering",
    "print_job.delivery_failed",
  ])("recognises %s", (code) => {
    expect(isPrintSendFailureCode(code)).toBe(true);
  });

  it.each(["print_job.unknown_reason", "EPIPE", null])("refuses %s", (code) => {
    expect(isPrintSendFailureCode(code)).toBe(false);
  });
});

describe("FakeSink", () => {
  it("records each printer id + byte payload in send order", async () => {
    const sink = new FakeSink();
    await sink.send(target({ id: "a" }), new Uint8Array([1, 2]));
    await sink.send(target({ id: "b" }), new Uint8Array([3]));
    expect(sink.written).toEqual([
      { printerId: "a", bytes: new Uint8Array([1, 2]) },
      { printerId: "b", bytes: new Uint8Array([3]) },
    ]);
  });
});

describe("NetworkTcpTransport", () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  /** A loopback TCP server that accumulates every byte it receives. `firstConnectionEnded` resolves
   * with all bytes once the client half-closes (its `end()`), so the assertion never races the
   * server's event loop. */
  async function listeningServer(): Promise<{
    port: number;
    firstConnectionEnded: Promise<Buffer>;
  }> {
    const chunks: Buffer[] = [];
    let resolveEnded!: (b: Buffer) => void;
    const firstConnectionEnded = new Promise<Buffer>((resolve) => (resolveEnded = resolve));
    const server = net.createServer((socket) => {
      socket.on("data", (chunk: Buffer) => chunks.push(chunk));
      socket.on("end", () => resolveEnded(Buffer.concat(chunks)));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("no port");
    return { port: address.port, firstConnectionEnded };
  }

  it("writes the exact bytes to the printer's host:port over TCP", async () => {
    const { port, firstConnectionEnded } = await listeningServer();
    await new NetworkTcpTransport().send(
      target({ transport: "network_tcp", host: "127.0.0.1", port }),
      new Uint8Array([0x1b, 0x40, 0x41]),
    );
    expect([...(await firstConnectionEnded)]).toEqual([0x1b, 0x40, 0x41]);
  });

  it("rejects when the printer refuses the connection (a down printer)", async () => {
    // Bind then immediately close, so the port is (almost certainly) unbound → ECONNREFUSED.
    const { port } = await listeningServer();
    for (const c of cleanups.splice(0)) await c(); // close the server, freeing the port
    await expect(
      new NetworkTcpTransport().send(
        target({ transport: "network_tcp", host: "127.0.0.1", port }),
        new Uint8Array([1]),
      ),
    ).rejects.toMatchObject({ reason: "print_job.connection_refused" });
  });

  it("reports connection failures with diagnostics", async () => {
    const socket = new EventEmitter() as unknown as net.Socket;
    socket.setTimeout = vi.fn().mockReturnValue(socket);
    const connect = vi.spyOn(net, "createConnection").mockReturnValue(socket);
    const send = () =>
      new NetworkTcpTransport().send(
        target({ transport: "network_tcp", host: "127.0.0.1" }),
        new Uint8Array([1]),
      );
    try {
      const unreachable = send();
      socket.emit("error", Object.assign(new Error("No route to host"), { code: "EHOSTUNREACH" }));
      await expect(unreachable).rejects.toMatchObject({ reason: "print_job.could_not_connect" });

      const refused = send();
      const detail = "connect ECONNREFUSED ::1:9100";
      socket.emit(
        "error",
        Object.assign(new AggregateError([new Error(detail)]), { code: "ECONNREFUSED" }),
      );
      await expect(refused).rejects.toMatchObject({
        reason: "print_job.connection_refused",
        message: expect.stringContaining(detail),
      });
    } finally {
      connect.mockRestore();
    }
  });

  it("rejects (rather than hanging) when the printer accepts the connection but never drains", async () => {
    // The server never attaches a `data` listener, so TCP flow control stalls the client's write,
    // and a payload larger than any socket buffer cannot finish flushing.
    const conns: net.Socket[] = [];
    const server = net.createServer((socket) => conns.push(socket)); // never read → stays paused
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanups.push(async () => {
      for (const s of conns) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("no port");
    const bigPayload = new Uint8Array(32 * 1024 * 1024); // exceeds any socket buffer → flush stalls
    await expect(
      new NetworkTcpTransport({ timeoutMs: 150 }).send(
        target({ transport: "network_tcp", host: "127.0.0.1", port: address.port }),
        bigPayload,
      ),
    ).rejects.toMatchObject({
      reason: "print_job.stopped_answering",
      message: expect.stringMatching(/timed out/),
    });
  });

  it("reports a failed flush when the printer resets the open connection", async () => {
    const server = net.createServer((socket) => {
      socket.once("data", () => socket.resetAndDestroy());
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const { port } = server.address() as net.AddressInfo;
    await expect(
      new NetworkTcpTransport().send(
        target({ transport: "network_tcp", host: "127.0.0.1", port }),
        new Uint8Array(32 * 1024 * 1024),
      ),
    ).rejects.toMatchObject({ reason: "print_job.stopped_answering" });
  });

  it("rejects a network_tcp printer with no host rather than dialling nowhere", async () => {
    await expect(
      new NetworkTcpTransport().send(
        target({ transport: "network_tcp", host: null }),
        new Uint8Array([1]),
      ),
    ).rejects.toThrow(/host/);
  });

  it("defaults a null port to 9100, the ESC/POS port", async () => {
    // Assert the DIALLED port without binding 9100 (which may be in use): stub createConnection to
    // capture the options and drive a clean connect+flush through a fake socket.
    let dialledPort: number | undefined;
    const fake = new EventEmitter() as unknown as net.Socket;
    (fake as unknown as { end: (data: unknown, cb: () => void) => void }).end = (_data, cb) => cb();
    // A plain EventEmitter has no `setTimeout`, which the transport calls.
    (fake as unknown as { setTimeout: (ms: number) => void }).setTimeout = () => {};
    const spy = vi.spyOn(net, "createConnection").mockImplementation(((
      opts: net.NetConnectOpts,
    ) => {
      dialledPort = (opts as net.TcpNetConnectOpts).port;
      queueMicrotask(() => fake.emit("connect"));
      return fake;
    }) as unknown as typeof net.createConnection);
    try {
      await new NetworkTcpTransport().send(
        target({ transport: "network_tcp", host: "127.0.0.1", port: null }),
        new Uint8Array([1]),
      );
      expect(dialledPort).toBe(9100);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("UsbTransport", () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  it("writes the exact bytes to the printer's device path", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-usb-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const devicePath = join(dir, "lp0");
    await writeFile(devicePath, "");
    await new UsbTransport().send(
      target({ transport: "usb", devicePath }),
      new Uint8Array([0x1d, 0x56, 0x00]),
    );
    expect([...(await readFile(devicePath))]).toEqual([0x1d, 0x56, 0x00]);
  });

  it("reports a disconnect if the USB device disappears after discovery", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-usb-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const printer = target({ transport: "usb", devicePath: join(dir, "lp0") });
    expect(
      await new UsbTransport().send(printer, new Uint8Array([1])).catch(printSendFailureCode),
    ).toBe("print_job.could_not_connect");
  });

  it.skipIf(process.getuid?.() === 0)(
    "could not connect when the USB device refuses to be opened, but not once writing began",
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "waitron-usb-"));
      cleanups.push(() => rm(dir, { recursive: true, force: true }));
      const printer = target({ transport: "usb", devicePath: join(dir, "lp0") });
      const send = () =>
        new UsbTransport().send(printer, new Uint8Array([1])).catch(printSendFailureCode);
      const handle = await open(printer.devicePath!, "w");
      await handle.close();
      const write = vi
        .spyOn(Object.getPrototypeOf(handle) as typeof handle, "writeFile")
        .mockRejectedValue(Object.assign(new Error("unplugged"), { code: "ENODEV" }));
      cleanups.push(() => Promise.resolve(write.mockRestore()));
      expect(await send()).toBe("print_job.delivery_failed");
      await chmod(printer.devicePath!, 0o444);
      expect(await send()).toBe("print_job.could_not_connect");
      expect(write).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects a usb printer with no device path", async () => {
    await expect(
      new UsbTransport().send(target({ transport: "usb", devicePath: null }), new Uint8Array([1])),
    ).rejects.toThrow(/usb printer .* has no device path/);
  });

  it("rejects when the device path cannot be written (a missing device directory)", async () => {
    await expect(
      new UsbTransport().send(
        target({ transport: "usb", devicePath: "/no/such/dir/lp0" }),
        new Uint8Array([1]),
      ),
    ).rejects.toThrow();
  });
});

describe("RoutingTransport", () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  class Recorder implements Transport {
    readonly seen: string[] = [];
    send(printer: PrinterTarget): Promise<void> {
      this.seen.push(printer.id);
      return Promise.resolve();
    }
  }

  it("dispatches to the adapter for the printer's transport", async () => {
    const network = new Recorder();
    const usb = new Recorder();
    const bluetooth = new Recorder();
    const router = new RoutingTransport({ network_tcp: network, usb, bluetooth });
    await router.send(target({ id: "n", transport: "network_tcp" }), new Uint8Array([1]));
    await router.send(target({ id: "u", transport: "usb" }), new Uint8Array([2]));
    await router.send(target({ id: "b", transport: "bluetooth" }), new Uint8Array([3]));
    expect(network.seen).toEqual(["n"]);
    expect(usb.seen).toEqual(["u"]);
    expect(bluetooth.seen).toEqual(["b"]);
  });

  it("throws for a cloud_poll printer — an agent never pushes to a self-polling printer", async () => {
    const router = new RoutingTransport({
      network_tcp: new Recorder(),
      usb: new Recorder(),
      bluetooth: new Recorder(),
    });
    await expect(
      router.send(target({ id: "c", transport: "cloud_poll" }), new Uint8Array([1])),
    ).rejects.toThrow(/cloud_poll/);
  });
});
