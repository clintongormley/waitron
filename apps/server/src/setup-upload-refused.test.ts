import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { makeMasterKey } from "@waitron/credentials";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { encodeMasterKeyCode } from "@waitron/shared";
import { mountSetup } from "./setup-api.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { useSetupArchiveUpload } from "./testing/setup-archive-upload.js";
import { masterKeyArchiveBytes } from "./testing/master-key-archive.js";

const drives = useSetupArchiveUpload();
const MASTER_KEY = makeMasterKey();
const MASTER_KEY_TEXT = encodeMasterKeyCode(MASTER_KEY);
const ARCHIVE = masterKeyArchiveBytes(Uint8Array.from([1, 2, 3]), MASTER_KEY);
const sockets: TLSSocket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy();
});
function tls() {
  const socket = new TLSSocket(new Socket());
  sockets.push(socket);
  return { incoming: { socket } };
}

const routes = {
  "/setup-api/restore/preview": {
    deps: (): Partial<SetupDeps> => ({
      previewRestore: vi.fn(async () => ({}) as never),
    }),
    body: (file: object) => ({ file, masterKey: MASTER_KEY_TEXT, environment: "preproduction" }),
    accepted: 200,
  },
  "/setup-api/recovery/stage": {
    deps: (): Partial<SetupDeps> => ({
      stageRecovery: vi.fn(async () => ({ stagedId: "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11" })),
      firstSetup: {
        coordinator: createFirstSetupCoordinator(),
        assertOtherAllowed: async () => {},
      },
    }),
    body: (file: object) => ({
      file,
      request: {
        eventId: "interactive-restore",
        source: { kind: "archive", masterKey: MASTER_KEY_TEXT, environment: "preproduction" },
      },
    }),
    accepted: 200,
  },
  "/setup-api/restore": {
    deps: (): Partial<SetupDeps> => ({
      stageRestore: vi.fn(async () => {}),
      requestRestart: vi.fn(),
      recoveryOperationPath: "/run/recovery-operation.json",
    }),
    body: (file: object) => ({ file, masterKey: MASTER_KEY_TEXT, environment: "preproduction" }),
    accepted: 202,
  },
} as const;

const paths = Object.keys(routes) as (keyof typeof routes)[];
const types = [
  "multipart/form-data; boundary=form",
  "application/octet-stream",
  "application/json-seq",
  "application/jsonl",
  "text/plain",
];

it.each(paths.flatMap((path) => types.map((type) => [path, type] as const)))(
  "%s refuses a %s body as body before reading it",
  async (path, type) => {
    const route = routes[path];
    const receiveArchive = vi.fn(drives);
    const app = new Hono();
    mountSetup(
      app,
      { environment: "preproduction", receiveArchive, ...route.deps() } as SetupDeps,
      () => {},
    );
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulls++;
          controller.enqueue(
            new TextEncoder().encode(JSON.stringify(route.body({ drive: "sda1", path: "x" }))),
          );
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const refused = await app.request(
      new Request(`https://box.test${path}`, {
        method: "POST",
        // The headers a raw upload once carried its master key and environment in.
        headers: {
          "content-type": type,
          "x-waitron-master-key": MASTER_KEY_TEXT,
          "x-waitron-restore-environment": "preproduction",
        },
        body,
        duplex: "half",
      } as RequestInit),
      undefined,
      tls(),
    );
    expect([refused.status, await refused.json()]).toEqual([
      400,
      { error: { code: "setup.request_invalid", params: { field: "body" } } },
    ]);
    expect(pulls).toBe(0);
    expect(receiveArchive).not.toHaveBeenCalled();

    // The refusal leaves the setup latch free, so the drive request the page sends is taken.
    const accepted = await app.request(
      path,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(route.body(await drives.onDrive(ARCHIVE))),
      },
      tls(),
    );
    expect(accepted.status).toBe(route.accepted);
  },
);
