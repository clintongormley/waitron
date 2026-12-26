import { getRequestListener } from "@hono/node-server";
import * as fs from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { streamFile } from "./admin-shutdown-download.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";

const PIECE = 64 * 1024;

type Leave = (socket: Socket) => void;
interface Served {
  bytes: number;
  promised?: number;
  piece?: number;
  /** Each read of the disk waits for it, and fails when it rejects. */
  disk?: (position: number) => Promise<void> | undefined;
}

async function serve({ bytes, promised = bytes, piece = PIECE, disk }: Served) {
  const folder = await mkdtemp(join(tmpdir(), "waitron-stream-file-"));
  onTestFinished(() => rm(folder, { force: true, recursive: true }));
  const path = join(folder, "checked.wbackup");
  await writeFile(path, Buffer.alloc(bytes));
  const finished = vi.fn<(complete: boolean) => void>();
  let reader!: fs.ReadStream;
  let outgoing!: ServerResponse;
  const read = (
    fd: number,
    into: Buffer,
    offset: number,
    length: number,
    position: number,
    done: (error: Error | null, count: number, into: Buffer) => void,
  ) =>
    void Promise.resolve(disk?.(position)).then(
      () => fs.read(fd, into, offset, length, position, done),
      (error: Error) => done(error, 0, into),
    );
  const app = new Hono<{ Bindings: { outgoing: ServerResponse } }>();
  app.get("/file", (c) => {
    outgoing = c.env.outgoing;
    return streamFile(c, {
      name: "checked.wbackup",
      bytes: promised,
      read: () =>
        (reader = fs.createReadStream(path, {
          start: 0,
          highWaterMark: piece,
          fs: { open: fs.open, close: fs.close, read },
        })),
      finish: finished,
    })!;
  });
  const server = createServer({ highWaterMark: 2 * piece }, getRequestListener(app.fetch));
  const held = await retainHttpListener("127.0.0.1", server);
  onTestFinished(async () => {
    server.closeAllConnections();
    await held.close();
  });
  return { port: held.port, finished, reader: () => reader, outgoing: () => outgoing };
}

/** Asks over a bare connection; `leave` runs once `after` bytes of the file have arrived. */
function ask(port: number, after = Infinity, leave: Leave = () => {}, method = "GET") {
  const socket = connect(port, "127.0.0.1").setEncoding("latin1");
  let answer = "";
  const received = () => answer.split("\r\n\r\n")[1]?.length ?? 0;
  socket.on("error", () => {});
  socket.on("data", (data) => {
    answer += data;
    if (received() >= after) leave(socket);
  });
  onTestFinished(() => void socket.destroy());
  socket.write(`${method} /file HTTP/1.1\r\nHost: box\r\n\r\n`);
  return { socket, received };
}

describe.each<[string, Leave]>([
  ["closes", (socket) => void socket.destroy()],
  ["resets", (socket) => void socket.resetAndDestroy()],
])("when the reader %s the connection", (_how, leave) => {
  it.each([
    [PIECE, PIECE, true],
    [300_000, 300_000, true],
    [3 * PIECE + 1, 3 * PIECE, false],
  ])("tells if a file of %i is whole once %i have arrived: %s", async (bytes, taken, whole) => {
    // A busy disk: past `taken` it answers once the box has seen the reader go, or after 100 ms
    // where the last piece itself waits for the disk's end.
    const gone = () =>
      vi.waitFor(() => expect(box.outgoing().destroyed).toBe(true), whole ? 100 : 10_000);
    const box = await serve({
      bytes,
      disk: (position) => (position < taken ? undefined : gone().catch(() => {})),
    });
    ask(box.port, taken, leave);
    await vi.waitFor(() => expect(box.finished).toHaveBeenCalled(), 10_000);
    expect(box.finished.mock.calls).toEqual([[whole]]);
    expect(box.reader().closed).toBe(true);
  });

  it("never counts a file read to its end whose last piece is still on the box", async () => {
    // Larger than the connection takes while nobody reads it, so the rest waits on the box.
    const bytes = 32 * 1024 * 1024;
    const box = await serve({ bytes, piece: bytes });
    const { socket } = ask(box.port, 1, (socket) => void socket.pause());
    await vi.waitFor(() => expect(box.outgoing()?.writableEnded).toBe(true), 10_000);
    expect(box.outgoing().writableFinished).toBe(false);
    leave(socket);
    await vi.waitFor(() => expect(box.finished).toHaveBeenCalled(), 10_000);
    expect(box.finished.mock.calls).toEqual([[false]]);
  });
});

const LONGER = "The file is longer than it was when measured";
const lastPieceFails = (position: number) =>
  position < 2 * PIECE ? undefined : Promise.reject(new Error("broken disk"));
it.each<[string, Served, string]>([
  ["the disk fails to finish", { bytes: 3 * PIECE, disk: lastPieceFails }, "broken disk"],
  ["one byte longer than its last whole piece", { bytes: PIECE + 1, promised: PIECE }, LONGER],
  ["a whole piece longer than promised", { bytes: 2 * PIECE, promised: PIECE }, LONGER],
  ["longer than promised within one piece", { bytes: 1_001, promised: 1_000 }, LONGER],
])("never counts a file %s, and cuts the answer short", async (_what, file, message) => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => errors.mockRestore());
  const box = await serve(file);
  const { socket, received } = ask(box.port);
  await vi.waitFor(() => expect(box.finished).toHaveBeenCalled());
  expect(box.finished.mock.calls).toEqual([[false]]);
  await vi.waitFor(() => expect(socket.destroyed).toBe(true));
  expect(received()).toBeLessThan(file.promised ?? file.bytes);
  expect(box.reader().closed).toBe(true);
  expect(errors.mock.calls).toEqual([[expect.objectContaining({ message })]]);
});

it.each<[string, Served, string, boolean]>([
  ["an empty file", { bytes: 0 }, "GET", true],
  ["a file shorter than promised", { bytes: 1_000, promised: 1_001 }, "GET", false],
  ["the headers only", { bytes: 1_000 }, "HEAD", false],
  ["the headers only of an empty file", { bytes: 0 }, "HEAD", false],
])("tells %s apart", async (_what, file, method, whole) => {
  const box = await serve(file);
  ask(box.port, Infinity, undefined, method);
  await vi.waitFor(() => expect(box.finished).toHaveBeenCalled());
  expect(box.finished.mock.calls).toEqual([[whole]]);
});
