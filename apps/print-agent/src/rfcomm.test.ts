import { ChildProcess } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type PrinterTarget, PrintSendError, printSendFailureCode } from "@waitron/print-agent";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RfcommTransport } from "./rfcomm.js";

const ADDRESS = "5A:4A:45:D4:FB:BB";
const ERRNO_97 = `rfcomm ${ADDRESS} channel 1: [Errno 97] Address family not supported by protocol`;

// Stands in for the interpreter: it records its arguments, its pid and its standard input under
// WT_RFCOMM_OUT, then does what the case's environment asks. `exec sleep` keeps the pid, so the
// recorded pid is the process a kill must reach.
const STUB = [
  "#!/bin/sh",
  'if [ -n "$WT_RFCOMM_EARLY" ]; then printf \'%s\\n\' "$WT_RFCOMM_STDERR" >&2; exit 1; fi',
  'printf \'%s\\n\' "$@" > "$WT_RFCOMM_OUT/argv"',
  'echo sent >> "$WT_RFCOMM_OUT/helper-calls"',
  'echo $$ > "$WT_RFCOMM_OUT/pid"',
  'cat > "$WT_RFCOMM_OUT/stdin"',
  'if [ -n "$WT_RFCOMM_HANG" ]; then exec sleep 30; fi',
  'if [ -n "$WT_RFCOMM_SLEEP" ]; then sleep "$WT_RFCOMM_SLEEP"; fi',
  'if [ -n "$WT_RFCOMM_SIGNAL" ]; then kill -TERM $$; fi',
  'if [ -n "$WT_RFCOMM_STDERR" ]; then printf \'%s\' "$WT_RFCOMM_STDERR" >&2; fi',
  'echo -n "$WT_RFCOMM_OUTPUT"',
  'exit "${WT_RFCOMM_EXIT:-0}"',
].join("\n");

// Imported by the real python3 ahead of the real helper, through PYTHONPATH: it replaces
// `socket.socket` with a fake that records what the helper asks of it under WT_RFCOMM_OUT, and
// supplies the Linux Bluetooth constants a Python built without them lacks (macOS has none).
const FAKE_SOCKET = [
  "import json, os, socket",
  "",
  "if not hasattr(socket, 'AF_BLUETOOTH'):",
  "    socket.AF_BLUETOOTH = 31",
  "if not hasattr(socket, 'BTPROTO_RFCOMM'):",
  "    socket.BTPROTO_RFCOMM = 3",
  "",
  "_out = os.environ['WT_RFCOMM_OUT']",
  "",
  "def _record(call, *args):",
  "    with open(os.path.join(_out, 'calls'), 'a') as f:",
  "        f.write(json.dumps([call, *args]) + '\\n')",
  "",
  "class FakeSocket:",
  "    def __init__(self, family=-1, type=-1, proto=-1, fileno=None):",
  "        _record('socket', family, type, proto)",
  "    def __enter__(self):",
  "        return self",
  "    def __exit__(self, *exc):",
  "        _record('close')",
  "    def settimeout(self, timeout):",
  "        _record('settimeout', timeout)",
  "    def connect(self, address):",
  "        _record('connect', *address)",
  "        errno = os.environ.get('WT_RFCOMM_CONNECT_ERRNO')",
  "        if errno:",
  "            raise OSError(int(errno), 'Host is down')",
  "    def sendall(self, data):",
  "        _record('sendall', len(data))",
  "        with open(os.path.join(_out, 'sent'), 'ab') as f:",
  "            if os.environ.get('WT_RFCOMM_SEND_ERROR'):",
  "                f.write(data[:1])",
  "                raise OSError(112, 'Host is down')",
  "            f.write(data)",
  "",
  "socket.socket = FakeSocket",
].join("\n");

const CONTROLS = [
  "WT_RFCOMM_OUT",
  "WT_RFCOMM_CONNECT_ERRNO",
  "WT_RFCOMM_SEND_ERROR",
  "WT_RFCOMM_OUTPUT",
  "WT_RFCOMM_EARLY",
  "WT_RFCOMM_HANG",
  "WT_RFCOMM_SLEEP",
  "WT_RFCOMM_SIGNAL",
  "WT_RFCOMM_STDERR",
  "WT_RFCOMM_EXIT",
  "WT_SDP_RESPONSE",
  "WT_SDP_EXIT",
  "WT_SDP_HANG",
  "WT_SDP_DELAY",
] as const;

let bin: string;
let stub: string;
let sdpBin: string;
let fakeSocketDir: string;
let out: string;
let savedPath: string | undefined;
let savedPythonPath: string | undefined;

beforeAll(async () => {
  bin = await mkdtemp(join(tmpdir(), "print-agent-rfcomm-bin-"));
  // Named `python3` so the default interpreter finds it on PATH.
  stub = join(bin, "python3");
  await writeFile(stub, `${STUB}\n`);
  await chmod(stub, 0o755);
  sdpBin = join(bin, "sdp");
  await mkdir(sdpBin);
  const sdp = join(sdpBin, "sdptool");
  await writeFile(
    sdp,
    [
      "#!/bin/sh",
      'printf \'%s\\n\' "$*" >> "$WT_RFCOMM_OUT/sdp-args"',
      'if [ -n "$WT_SDP_HANG" ]; then echo $$ > "$WT_RFCOMM_OUT/sdp-pid"; exec sleep 30; fi',
      'if [ -n "$WT_SDP_DELAY" ]; then sleep "$WT_SDP_DELAY"; fi',
      "printf '%s\\n' \"$WT_SDP_RESPONSE\"",
      'exit "${WT_SDP_EXIT:-0}"',
      "",
    ].join("\n"),
  );
  await chmod(sdp, 0o755);
  fakeSocketDir = join(bin, "fake-socket");
  await mkdir(fakeSocketDir);
  await writeFile(join(fakeSocketDir, "sitecustomize.py"), `${FAKE_SOCKET}\n`);
});
afterAll(async () => {
  await rm(bin, { recursive: true, force: true });
});

beforeEach(async () => {
  out = await mkdtemp(join(tmpdir(), "print-agent-rfcomm-out-"));
  process.env.WT_RFCOMM_OUT = out;
  savedPath = process.env.PATH;
  process.env.PATH = `${sdpBin}${delimiter}${savedPath ?? ""}`;
  savedPythonPath = process.env.PYTHONPATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  if (savedPythonPath === undefined) delete process.env.PYTHONPATH;
  else process.env.PYTHONPATH = savedPythonPath;
  for (const name of CONTROLS) delete process.env[name];
  await rm(out, { recursive: true, force: true });
});

function target(over: Partial<PrinterTarget> = {}): PrinterTarget {
  return {
    id: "p1",
    transport: "bluetooth",
    host: null,
    port: null,
    devicePath: ADDRESS,
    ...over,
  };
}

const argv = async (): Promise<string[]> =>
  (await readFile(join(out, "argv"), "utf8")).split("\n").slice(0, -1);

describe("RfcommTransport", () => {
  it("discovers the addressed serial channel and caches it without changing the bytes", async () => {
    process.env.WT_SDP_RESPONSE = 'Protocol Descriptor List:\n  "RFCOMM" (0x0003)\n    Channel: 7';
    const transport = new RfcommTransport({ python: stub });
    const bytes = new Uint8Array([0, 255, 65]);
    await transport.send(target(), bytes);
    await transport.send(target(), bytes);
    expect(await argv()).toContain("7");
    expect(new Uint8Array(await readFile(join(out, "stdin")))).toEqual(bytes);
    expect(await readFile(join(out, "sdp-args"), "utf8")).toBe(`search --bdaddr ${ADDRESS} SP\n`);
  });

  it("remembers a separate channel for each Bluetooth address", async () => {
    const otherAddress = "5A:4A:45:D4:FB:BC";
    const transport = new RfcommTransport({ python: stub });
    const bytes = new Uint8Array([65]);
    process.env.WT_SDP_RESPONSE = "Channel: 7";
    await transport.send(target(), bytes);
    process.env.WT_SDP_RESPONSE = "Channel: 12";
    await transport.send(target({ id: "p2", devicePath: otherAddress }), bytes);
    expect((await argv())[2]).toBe("12");
    await transport.send(target(), bytes);
    expect((await argv())[2]).toBe("7");
    expect(await readFile(join(out, "sdp-args"), "utf8")).toBe(
      `search --bdaddr ${ADDRESS} SP\nsearch --bdaddr ${otherAddress} SP\n`,
    );
  });

  it(
    "uses the advertised channel when discovery takes 3.3 seconds",
    { timeout: 12_000 },
    async () => {
      process.env.WT_SDP_DELAY = "3.3";
      process.env.WT_SDP_RESPONSE = "Channel: 7";
      const transport = new RfcommTransport({ python: stub });
      await transport.send(target(), new Uint8Array([65]));
      const firstChannel = (await argv())[2];
      await transport.send(target(), new Uint8Array([66]));
      expect([firstChannel, (await argv())[2]]).toEqual(["7", "7"]);
      expect(await readFile(join(out, "sdp-args"), "utf8")).toBe(`search --bdaddr ${ADDRESS} SP\n`);
    },
  );

  it.each(["", "Channel: 3\nChannel: 7", "Channel: 0\nChannel: 31"])(
    "caches channel 1 after a successful inconclusive lookup (%s)",
    async (response) => {
      process.env.WT_SDP_RESPONSE = response;
      const transport = new RfcommTransport({ python: stub });
      await transport.send(target(), new Uint8Array([65]));
      await transport.send(target(), new Uint8Array([66]));
      expect((await argv())[2]).toBe("1");
      expect((await readFile(join(out, "sdp-args"), "utf8")).trim().split("\n")).toHaveLength(1);
    },
  );

  it("remembers a fallback that sent successfully and rediscovers after a failed send", async () => {
    const transport = new RfcommTransport({ python: stub });
    process.env.WT_SDP_EXIT = "1";
    await transport.send(target(), new Uint8Array([65]));
    const firstChannel = (await argv())[2];
    delete process.env.WT_SDP_EXIT;
    process.env.WT_SDP_RESPONSE = "Channel: 7";
    process.env.WT_RFCOMM_EXIT = "1";
    await expect(transport.send(target(), new Uint8Array([66]))).rejects.toThrow(
      "bluetooth printer p1: the Bluetooth helper exited with 1",
    );
    const failedChannel = (await argv())[2];
    delete process.env.WT_RFCOMM_EXIT;
    process.env.WT_SDP_RESPONSE = "Channel: 9";
    await transport.send(target(), new Uint8Array([67]));
    expect([firstChannel, failedChannel, (await argv())[2]]).toEqual(["1", "1", "9"]);
    expect((await readFile(join(out, "sdp-args"), "utf8")).trim().split("\n")).toHaveLength(2);
    expect((await readFile(join(out, "helper-calls"), "utf8")).trim().split("\n")).toHaveLength(3);
  });

  it("kills a stalled lookup and remembers the fallback after a successful send", async () => {
    process.env.WT_SDP_HANG = "1";
    const transport = new RfcommTransport({ python: stub, lookupTimeoutMs: 50 });
    await transport.send(target(), new Uint8Array([65]));
    expect((await argv())[2]).toBe("1");
    const pid = Number(await readFile(join(out, "sdp-pid"), "utf8"));
    await expect.poll(() => isAlive(pid), { timeout: 2000 }).toBe(false);
    delete process.env.WT_SDP_HANG;
    process.env.WT_SDP_RESPONSE = "Channel: 8";
    await transport.send(target(), new Uint8Array([66]));
    expect((await argv())[2]).toBe("1");
    expect(await readFile(join(out, "sdp-args"), "utf8")).toBe(`search --bdaddr ${ADDRESS} SP\n`);
  });

  it.each(["absent", "python3/below-a-file"])(
    "uses channel 1 when sdptool at %s cannot be started",
    async (name) => {
      await new RfcommTransport({ python: stub, sdptool: join(bin, name) }).send(
        target(),
        new Uint8Array([65]),
      );
      expect((await argv())[2]).toBe("1");
    },
  );

  it("hands the script, address, channel and timeout in seconds to the interpreter, and the job's bytes on its standard input", async () => {
    const bytes = new Uint8Array([0x1b, 0x40, 0x00, 0x0a, 0xff, 0x41]);
    const transport = new RfcommTransport({
      python: stub,
      script: "/opt/helper/rfcomm-send.py",
      channel: 3,
      timeoutMs: 1500,
    });
    await expect(transport.send(target(), bytes)).resolves.toBeUndefined();
    expect(await argv()).toStrictEqual(["/opt/helper/rfcomm-send.py", ADDRESS, "3", "1.5"]);
    await expect(readFile(join(out, "sdp-args"))).rejects.toThrow(/ENOENT/);
    expect(new Uint8Array(await readFile(join(out, "stdin")))).toStrictEqual(bytes);
  });

  it("runs python3 from PATH on the helper beside this module, over channel 1 with a 20 second timeout, by default", async () => {
    process.env.PATH = `${bin}${delimiter}${sdpBin}${delimiter}${savedPath ?? ""}`;
    await new RfcommTransport().send(target(), new Uint8Array([0x41]));
    expect(await argv()).toStrictEqual([
      fileURLToPath(new URL("./rfcomm-send.py", import.meta.url)),
      ADDRESS,
      "1",
      "20",
    ]);
  });

  it("rejects with the helper's last non-empty error line when it exits non-zero", async () => {
    process.env.WT_RFCOMM_EXIT = "1";
    process.env.WT_RFCOMM_STDERR = `a first line\n${ERRNO_97}\n\n`;
    await expect(
      new RfcommTransport({ python: stub }).send(target(), new Uint8Array([0x41])),
    ).rejects.toThrow(new Error(`bluetooth printer p1: ${ERRNO_97}`));
  });

  it.each(["", "unknown"])("treats helper output %j as uncertain on failure", async (output) => {
    process.env.WT_RFCOMM_EXIT = "1";
    process.env.WT_RFCOMM_OUTPUT = output;
    const sent = new RfcommTransport({ python: stub }).send(target(), new Uint8Array([1]));
    expect(await sent.catch(printSendFailureCode)).toBe("print_job.delivery_failed");
  });

  it("names the exit code when the helper exits non-zero without saying why", async () => {
    process.env.WT_RFCOMM_EXIT = "3";
    await expect(
      new RfcommTransport({ python: stub }).send(target(), new Uint8Array([0x41])),
    ).rejects.toThrow(new Error("bluetooth printer p1: the Bluetooth helper exited with 3"));
  });

  it("names the signal when the helper is killed", async () => {
    process.env.WT_RFCOMM_SIGNAL = "1";
    await expect(
      new RfcommTransport({ python: stub }).send(target(), new Uint8Array([0x41])),
    ).rejects.toThrow(new Error("bluetooth printer p1: the Bluetooth helper exited with SIGTERM"));
  });

  it("rejects with the helper's error when it dies before reading a job larger than a pipe holds", async () => {
    process.env.WT_RFCOMM_EARLY = "1";
    process.env.WT_RFCOMM_STDERR = ERRNO_97;
    await expect(
      new RfcommTransport({ python: stub }).send(target(), new Uint8Array(4 * 1024 * 1024)),
    ).rejects.toThrow(new Error(`bluetooth printer p1: ${ERRNO_97}`));
  });

  it.each([
    ["no-such-python", /ENOENT/],
    ["python3/below-a-file", /ENOTDIR/],
  ])("rejects, naming the interpreter, when %s cannot be started", async (name, reason) => {
    const missing = join(bin, name);
    const sent = new RfcommTransport({ python: missing }).send(target(), new Uint8Array([0x41]));
    await expect(sent).rejects.toThrow(`bluetooth printer p1: could not run ${missing}`);
    await expect(sent).rejects.toThrow(reason);
    expect(await sent.catch(printSendFailureCode)).toBe("print_job.could_not_connect");
  });

  it("stays uncertain when a helper that has the bytes cannot be killed", async () => {
    process.env.WT_RFCOMM_HANG = "1";
    const kill = vi.spyOn(ChildProcess.prototype, "kill").mockImplementation(function (
      this: ChildProcess,
    ) {
      this.emit(
        "error",
        Object.assign(new Error("kill EPERM"), { code: "EPERM", syscall: "kill" }),
      );
      return false;
    });
    try {
      const transport = new RfcommTransport({ python: stub, timeoutMs: 200, graceMs: 200 });
      const sent = transport.send(target(), new Uint8Array([65]));
      await expect(sent).rejects.toThrow(
        new Error("bluetooth printer p1: the Bluetooth helper could not be stopped: kill EPERM"),
      );
      expect(await sent.catch(printSendFailureCode)).toBe("print_job.delivery_failed");
      expect(await readFile(join(out, "stdin"), "utf8")).toBe("A");
    } finally {
      const [helper] = kill.mock.contexts as ChildProcess[];
      kill.mockRestore();
      helper?.kill("SIGKILL");
    }
  });

  it("kills a helper past twice the timeout plus the grace period and forgets its channel", async () => {
    const transport = new RfcommTransport({ python: stub, timeoutMs: 200, graceMs: 200 });
    const bytes = new Uint8Array([0x41]);
    process.env.WT_SDP_RESPONSE = "Channel: 7";
    await transport.send(target(), bytes);
    await rm(join(out, "pid"));
    process.env.WT_RFCOMM_HANG = "1";
    const started = Date.now();
    await expect(transport.send(target(), bytes)).rejects.toThrow(
      new Error("bluetooth printer p1 timed out after 600ms"),
    );
    expect(Date.now() - started).toBeGreaterThanOrEqual(595);
    const pid = Number(await readFile(join(out, "pid"), "utf8"));
    await expect.poll(() => isAlive(pid), { timeout: 2000 }).toBe(false);
    delete process.env.WT_RFCOMM_HANG;
    process.env.WT_SDP_RESPONSE = "Channel: 9";
    await transport.send(target(), bytes);
    expect((await argv())[2]).toBe("9");
  });

  // The helper's timeout bounds its connect and, again, its send, so a healthy job can take up to
  // twice it.
  it("lets a helper finish that runs past its timeout but within twice it", async () => {
    process.env.WT_RFCOMM_SLEEP = "1.6";
    await expect(
      new RfcommTransport({ python: stub, timeoutMs: 1000, graceMs: 300 }).send(
        target(),
        new Uint8Array([0x41]),
      ),
    ).resolves.toBeUndefined();
  });

  it.each([
    ["has no device path", null],
    ["has a device path that is not a Bluetooth address", "/dev/rfcomm0"],
  ])("rejects without running the helper when the printer %s", async (_, devicePath) => {
    const sent = new RfcommTransport({ python: stub }).send(
      target({ devicePath }),
      new Uint8Array([0x41]),
    );
    await expect(sent).rejects.toThrow(/^bluetooth printer p1 /);
    await expect(sent).rejects.toThrow(/Bluetooth address/);
    await expect(readFile(join(out, "argv"))).rejects.toThrow(/ENOENT/);
  });
});

// The real python3 runs the real helper beside this module; only its socket is the fake above.
describe("RfcommTransport running the real helper", () => {
  beforeEach(() => {
    process.env.PYTHONPATH = fakeSocketDir;
  });

  const calls = async (): Promise<unknown[][]> =>
    (await readFile(join(out, "calls"), "utf8"))
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as unknown[]);

  it("opens an RFCOMM socket to the printer's address on channel 1 and sends every byte of the job", async () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 7) % 256);
    expect(bytes).toContain(0x00);
    expect(bytes).toContain(0xff);
    await expect(new RfcommTransport().send(target(), bytes)).resolves.toBeUndefined();
    const recorded = await calls();
    expect(recorded.slice(0, 3)).toStrictEqual([
      ["socket", 31, 1, 3],
      ["settimeout", 20],
      ["connect", ADDRESS, 1],
    ]);
    expect(recorded.at(-1)).toStrictEqual(["close"]);
    expect(new Uint8Array(await readFile(join(out, "sent")))).toStrictEqual(bytes);
  });

  it("keeps a failure after the first byte uncertain", async () => {
    process.env.WT_RFCOMM_SEND_ERROR = "1";
    const sent = new RfcommTransport().send(target(), new Uint8Array([65, 66]));
    expect(await sent.catch(printSendFailureCode)).toBe("print_job.delivery_failed");
    expect(await readFile(join(out, "sent"), "utf8")).toBe("A");
  });

  it("rejects with the helper's error line when the connection fails, having sent nothing", async () => {
    process.env.WT_RFCOMM_CONNECT_ERRNO = "112";
    const sent = new RfcommTransport().send(target(), new Uint8Array([0x41]));
    await expect(sent).rejects.toBeInstanceOf(PrintSendError);
    await expect(sent).rejects.toMatchObject({
      message: `bluetooth printer p1: rfcomm ${ADDRESS} channel 1: [Errno 112] Host is down`,
    });
    expect((await calls()).map(([call]) => call)).toStrictEqual([
      "socket",
      "settimeout",
      "connect",
      "close",
    ]);
    await expect(readFile(join(out, "sent"))).rejects.toThrow(/ENOENT/);
    expect(await sent.catch(printSendFailureCode)).toBe("print_job.could_not_connect");
  });
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
