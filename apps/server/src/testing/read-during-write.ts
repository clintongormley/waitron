import { setTimeout as delay } from "node:timers/promises";
import type { Database, Transaction } from "@waitron/db";

export async function readDuringWrite(
  db: Database,
  write: (tx: Transaction) => unknown,
  read: () => Response | Promise<Response>,
): Promise<Response> {
  let entered!: () => void;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writer = db.withWriteLock(async () => {
    await write(db);
    entered();
    await released;
  });
  const deadline = new AbortController();
  let request: Promise<Response> | undefined;
  try {
    await Promise.race([held, writer]);
    request = Promise.resolve(read());
    const response = await Promise.race([
      request,
      delay(750, undefined, { signal: deadline.signal }),
    ]);
    if (response === undefined)
      throw new Error("Read did not answer within 750 ms of a held write");
    return response;
  } finally {
    deadline.abort();
    release();
    await writer;
    await request;
  }
}
