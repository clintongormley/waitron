import { expect, it, vi } from "vitest";
import { SetupApi } from "./client.js";

const credentials = {
  recoveryOperation: {
    binding: {
      module: "test-regime",
      action: "restore",
      eventId: "paper-42",
      sourceId: "selected-digest",
      targetNodeId: "d0000000-0000-4000-8000-000000000001",
    },
    input: { signed: "outside-allocation" },
  },
  nodeRecoverySecret: "node-key-separate",
};

const file = { drive: "sda1", path: "backups/waitron-backup-2026-11-28T10-00-00Z.enc" };

const sentBody = (init: RequestInit | undefined): Record<string, unknown> =>
  JSON.parse(init!.body as string) as Record<string, unknown>;

it("sends the drive file and separate recovery credentials as JSON fields", async () => {
  const transport = vi.fn<typeof fetch>(async () =>
    Response.json({ restoreStaged: true, restarting: true }, { status: 202 }),
  );
  const api = new SetupApi("", transport);
  await api.restore(file, "archive-key", "selected-digest", true, credentials);
  expect(transport.mock.calls[0]![0]).toBe("/setup-api/restore");
  const init = transport.mock.calls[0]![1]!;
  expect(init.headers).toEqual({ "content-type": "application/json" });
  expect(init.credentials).toBe("include");
  const body = sentBody(init);
  expect(body.file).toEqual(file);
  expect(body.masterKey).toBe("archive-key");
  expect(body.selectedSourceId).toBe("selected-digest");
  expect(Object.hasOwn(body, "recoveryKey")).toBe(false);
  expect(Object.hasOwn(body, "environment")).toBe(false);
  expect(body.oldBoxGone).toBe("1");
  expect(body.nodeRecoverySecret).toBe("node-key-separate");
  expect(body.recoveryOperation).toEqual(credentials.recoveryOperation);
});

it("a file restore sends the master key once, as masterKey, and never a backup key", async () => {
  const transport = vi.fn<typeof fetch>(async () =>
    Response.json({ restoreStaged: true, restarting: true }, { status: 202 }),
  );
  const api = new SetupApi("", transport);
  await api.restore(file, "typed master key", "selected-digest", false, {
    ...credentials,
    nodeRecoverySecret: "typed master key",
  });
  const body = sentBody(transport.mock.calls[0]![1]);
  expect(body.masterKey).toBe("typed master key");
  expect(Object.hasOwn(body, "nodeRecoverySecret")).toBe(false);
  expect(Object.hasOwn(body, "recoveryKey")).toBe(false);
  expect(body.recoveryOperation).toEqual(credentials.recoveryOperation);
});

it("forwards Cloud recovery credentials in JSON, with no credential in the URL", async () => {
  const transport = vi.fn<typeof fetch>(async () =>
    Response.json({ restoreStaged: true, restarting: true }, { status: 202 }),
  );
  const api = new SetupApi("", transport);
  const { nodeRecoverySecret: masterKey, ...recovery } = credentials;
  await api.restoreFromCloud("selected-point", masterKey, true, credentials);
  expect(transport).toHaveBeenCalledWith("/setup-api/cloud-recovery/restore", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pointId: "selected-point", masterKey, oldBoxGone: true, ...recovery }),
  });
});

it("preserves the refusal and its field when a drive file recovery is rejected", async () => {
  const api = new SetupApi("", async () =>
    Response.json(
      { error: { code: "setup.request_invalid", params: { field: "nodeRecoverySecret" } } },
      { status: 400 },
    ),
  );
  await expect(
    api.restore(file, "archive-key", "selected-digest", true, credentials),
  ).rejects.toEqual({
    code: "setup.request_invalid",
    params: { field: "nodeRecoverySecret" },
    status: 400,
  });
});

it("keeps the selected source and isolation declarations in a drive file recovery", async () => {
  let submitted: Record<string, unknown> | undefined;
  const api = new SetupApi("", async (_url, init) => {
    submitted = sentBody(init);
    return Response.json({ restoreStaged: true, restarting: true }, { status: 202 });
  });
  const recoveryContext = {
    selectedSourceId: "selected-digest",
    oldBoxGone: true,
    soleRecovery: true,
  };
  await api.restore(file, "archive-key", "selected-digest", true, {
    ...credentials,
    recoveryContext,
  });
  expect(submitted?.recoveryContext).toEqual(recoveryContext);
  expect(submitted?.nodeRecoverySecret).toBe("node-key-separate");
  expect(submitted?.recoveryOperation).toEqual(credentials.recoveryOperation);
});

it.each(["timeout", "disconnect"])(
  "explains an interrupted connection (%s) on every drive file route",
  async (failure) => {
    const api = new SetupApi("", async () => {
      if (failure === "disconnect") throw new TypeError("Failed to fetch");
      return new Response("Request Timeout", { status: 408 });
    });
    for (const run of [
      () => api.previewRestore(file, "key"),
      () => api.stageRecovery(file, "key", "event"),
      () => api.restore(file, "key", "selected-digest", false, credentials),
    ]) {
      await expect(run()).rejects.toMatchObject({ code: "restore.connection_interrupted" });
    }
  },
);
