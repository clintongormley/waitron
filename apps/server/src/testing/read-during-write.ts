import { clearTimeout, setTimeout } from "node:timers";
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
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: Promise<Response> | undefined;
  try {
    await Promise.race([held, writer]);
    request = Promise.resolve(read());
    const response = await Promise.race([
      request,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(resolve, 750);
      }),
    ]);
    if (response === undefined)
      throw new Error("Read did not answer within 750 ms of a held write");
    return response;
  } finally {
    clearTimeout(timer);
    release();
    await writer;
    await request;
  }
}
