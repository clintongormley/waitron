import { dirname, join } from "node:path";
import { mkdir, mkdtemp, readFile, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { AppError } from "@waitron/shared";
import { createSetupOperationStore } from "./setup-operation.js";

const dirs: string[] = [];
async function stateDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "waitron-setup-operation-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("setup operation store", () => {
  it("persists progress and resumes the same request after constructing a new store", async () => {
    const dir = await stateDir();
    const first = createSetupOperationStore(dir);

    await first.run("provision", "request-a", async (operation) => {
      expect(operation.phase).toBe("started");
      await operation.advance("venue_committed", { tenantId: "taxpayer-1" });
    });

    const resumed = createSetupOperationStore(dir);
    await resumed.run("provision", "request-a", async (operation) => {
      expect(operation.phase).toBe("venue_committed");
      expect(operation.data).toEqual({ tenantId: "taxpayer-1" });
      await operation.complete({ tenantId: "taxpayer-1" });
    });

    await expect(resumed.read()).resolves.toMatchObject({
      kind: "provision",
      requestHash: "request-a",
      phase: "complete",
      data: { tenantId: "taxpayer-1" },
    });
  });

  it("refuses a different operation while incomplete", async () => {
    const store = createSetupOperationStore(await stateDir());
    await store.run("provision", "request-a", async () => {});

    await expect(store.run("adopt", "request-b", async () => {})).rejects.toMatchObject({
      code: "setup.operation_conflict",
    });
  });

  it("serializes concurrent handlers", async () => {
    const store = createSetupOperationStore(await stateDir());
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const first = store.run("provision", "request-a", async () => held);
    await new Promise((resolve) => setTimeout(resolve, 10));

    await expect(store.run("provision", "request-a", async () => {})).rejects.toMatchObject({
      code: "setup.already_provisioning",
    });
    release();
    await first;
  });

  it("discards validation failures so a corrected request can proceed", async () => {
    const store = createSetupOperationStore(await stateDir());

    await expect(
      store.run("provision", "invalid-request", async () => {
        throw new AppError("person.email_invalid", {});
      }),
    ).rejects.toMatchObject({ code: "person.email_invalid" });

    await expect(
      store.run("provision", "corrected-request", async (operation) => {
        await operation.advance("venue_committed");
      }),
    ).resolves.toBeUndefined();
  });

  const validState = {
    version: 1,
    id: "operation-1",
    kind: "provision",
    requestHash: "request-a",
    phase: "started",
    data: {},
    updatedAt: "2026-09-23T00:00:00.000Z",
  };

  it("reads a well-formed saved operation back as it was written", async () => {
    const dir = await stateDir();
    await mkdir(join(dir, "flows/setup"), { recursive: true });
    await mkdir(dirname(join(dir, "flows/setup/operation.json")), { recursive: true });
    await writeFile(join(dir, "flows/setup/operation.json"), JSON.stringify(validState));
    await expect(createSetupOperationStore(dir).read()).resolves.toEqual(validState);
  });

  it.each([
    ["is not JSON", "not-json"],
    ["has another version", JSON.stringify({ ...validState, version: 2 })],
    ["has no id", JSON.stringify({ ...validState, id: undefined })],
    ["names an unknown kind", JSON.stringify({ ...validState, kind: "migrate" })],
    ["has no kind", JSON.stringify({ ...validState, kind: undefined })],
    ["has no request hash", JSON.stringify({ ...validState, requestHash: 7 })],
    ["names an unknown phase", JSON.stringify({ ...validState, phase: "finished" })],
    ["has no phase", JSON.stringify({ ...validState, phase: undefined })],
    ["has non-object data", JSON.stringify({ ...validState, data: "text" })],
    ["has null data", JSON.stringify({ ...validState, data: null })],
    ["has list data", JSON.stringify({ ...validState, data: [] })],
    ["has no update time", JSON.stringify({ ...validState, updatedAt: undefined })],
  ])("refuses a saved operation that %s", async (_label, raw) => {
    const dir = await stateDir();
    await mkdir(join(dir, "flows/setup"), { recursive: true });
    await mkdir(dirname(join(dir, "flows/setup/operation.json")), { recursive: true });
    await writeFile(join(dir, "flows/setup/operation.json"), raw);
    const store = createSetupOperationStore(dir);
    await expect(store.read()).rejects.toMatchObject({ code: "setup.operation_conflict" });
    await expect(store.run("provision", "request-a", async () => {})).rejects.toMatchObject({
      code: "setup.operation_conflict",
    });
  });

  it("reports the handler's own failure when the unstarted operation's record is already gone", async () => {
    const dir = await stateDir();
    const store = createSetupOperationStore(dir);
    await expect(
      store.run("provision", "request-a", async () => {
        await unlink(join(dir, "flows/setup/operation.json"));
        throw new AppError("person.email_invalid", {});
      }),
    ).rejects.toMatchObject({ code: "person.email_invalid" });
    await expect(store.read()).resolves.toBeNull();
  });

  const leftover = async (raw: string) => {
    const dir = await stateDir();
    const path = join(dir, "flows/setup/operation.json");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, raw);
    const dropped = await createSetupOperationStore(dir).dropRestoreOrJoinAtFirstStep();
    const left = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => error.code);
    return { dropped, left };
  };

  it.each(["restore", "adopt"])(
    "drops a leftover %s that never passed its first step",
    async (kind) => {
      expect(await leftover(JSON.stringify({ ...validState, kind }))).toEqual({
        dropped: true,
        left: "ENOENT",
      });
    },
  );

  it.each([
    ["a venue being created", JSON.stringify(validState)],
    [
      "a join past its first step",
      JSON.stringify({ ...validState, kind: "adopt", phase: "venue_committed" }),
    ],
    ["an import", JSON.stringify({ ...validState, kind: "import" })],
    [
      "a restore past its first step",
      JSON.stringify({ ...validState, kind: "restore", phase: "venue_committed" }),
    ],
    ["a finished restore", JSON.stringify({ ...validState, kind: "restore", phase: "complete" })],
    ["an unreadable record", "not-json"],
  ])("keeps %s when clearing an interrupted restore or join", async (_label, raw) => {
    expect(await leftover(raw)).toEqual({ dropped: false, left: raw });
  });

  it("has nothing to drop when no operation was saved", async () => {
    const store = createSetupOperationStore(await stateDir());
    await expect(store.dropRestoreOrJoinAtFirstStep()).resolves.toBe(false);
  });
});
