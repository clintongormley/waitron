import { createReadStream, type ReadStream } from "node:fs";
import { Readable } from "node:stream";
import { AppError } from "@waitron/shared";
import type { Context } from "hono";
import type { AdminShutdown } from "./admin-shutdown.js";
import { outgoingOf } from "./restart-after-response.js";
import "./errors.js";

export interface OutgoingFile {
  name: string;
  bytes: number;
  read: () => ReadStream;
  /** Cuts the download off when it aborts. */
  signal?: AbortSignal;
  /** Called once the reader has closed. */
  finish?: (complete: boolean) => void;
}

export function streamShutdownDownload(
  c: Context,
  download: Awaited<ReturnType<AdminShutdown["beginDownload"]>>,
): Response {
  const response = streamFile(c, { ...download, read: () => createReadStream(download.path) });
  if (response === undefined) {
    download.finish(false);
    throw new AppError("box.shutdown_in_progress", {});
  }
  return response;
}

/** The connection to answer on; undefined when the browser has already gone. */
export function liveOutgoing(c: Context) {
  const outgoing = outgoingOf(c);
  return outgoing?.destroyed || c.req.raw.signal.aborted ? undefined : outgoing;
}

/** Undefined, with nothing read, when the browser has already gone. */
export function streamFile(c: Context, file: OutgoingFile): Response | undefined {
  const outgoing = liveOutgoing(c);
  const signal = AbortSignal.any([c.req.raw.signal, ...(file.signal ? [file.signal] : [])]);
  if (!outgoing || signal.aborted) return undefined;
  const reader = file.read();
  const body = Readable.toWeb(reader, { strategy: { highWaterMark: 0 } });
  function close(complete: boolean): void {
    outgoing!.off("finish", sent);
    outgoing!.off("close", interrupted);
    signal.removeEventListener("abort", aborted);
    if (reader.closed) file.finish?.(complete);
    else {
      reader.once("close", () => file.finish?.(complete));
      reader.destroy();
    }
  }
  // Reading the whole file into the HTTP adapter does not prove that it wrote the response.
  function sent(): void {
    close(!signal.aborted && reader.readableEnded && reader.bytesRead === file.bytes);
  }
  function interrupted(): void {
    close(false);
  }
  function aborted(): void {
    interrupted();
    outgoing!.destroy();
  }
  signal.addEventListener("abort", aborted, { once: true });
  outgoing.once("finish", sent);
  outgoing.once("close", interrupted);
  reader.once("close", () => {
    if (signal.aborted || !reader.readableEnded) interrupted();
  });
  return c.body(body as ReadableStream<Uint8Array>, 200, {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename="${file.name}"`,
    "Content-Length": String(file.bytes),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
}
