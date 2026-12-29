import { REVIEWED_BUCKET } from "../widgets/test-helpers.js";
import { expect, it, vi } from "vitest";
import { SetupApi, sameBackupFile } from "./client.js";

it("reviews the chosen drive file without putting its key in the URL or a header", async () => {
  const selected = {
    sourceId: "selected-copy",
    createdAt: "2026-10-01T08:00:00.000Z",
    environment: "preproduction",
    nodeId: "saved-node",
    nodeRecoveryKeyName: "Amber Hill",
    taxpayer: { legalName: "Saved venue", taxId: "89890001K" },
    venueName: "Saved venue",
  };
  const transport = vi.fn(async () => new Response(JSON.stringify(selected), { status: 200 }));
  const api = new SetupApi("", transport);
  const file = { drive: "sda1", path: "backups/waitron-backup-2026-11-28T10-00-00Z.enc" };
  expect(await api.previewRestore(file, "archive-key")).toEqual(selected);
  expect(transport).toHaveBeenCalledWith("/setup-api/restore/preview", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file, masterKey: "archive-key" }),
  });
});

it("preserves the preview refusal code, field and HTTP status", async () => {
  const api = new SetupApi(
    "",
    async () =>
      new Response(
        JSON.stringify({ error: { code: "setup.request_invalid", params: { field: "artifact" } } }),
        { status: 400 },
      ),
  );
  await expect(
    api.previewRestore(
      { drive: "sda1", path: "backups/waitron-backup-2026-11-28T10-00-00Z.enc" },
      "archive-key",
    ),
  ).rejects.toEqual({ code: "setup.request_invalid", params: { field: "artifact" }, status: 400 });
});

it.each(["bucket", "cloud"])(
  "reviews the %s source with secret inputs only in the request body",
  async (kind) => {
    const metadata = { nodeRecoveryKeyName: "Amber Hill" };
    const transport = vi.fn(async () => Response.json(metadata));
    const api = new SetupApi("", transport);
    const { bucket, masterKey } = REVIEWED_BUCKET;
    const source = { bucket, masterKey };
    const outcome =
      kind === "bucket"
        ? await api.previewBucketRestore(source, true)
        : await api.previewCloudRestore("selected-point", masterKey);
    expect(outcome).toEqual(metadata);
    expect(transport).toHaveBeenCalledWith(
      kind === "bucket" ? "/setup-api/restore-bucket/preview" : "/setup-api/cloud-recovery/preview",
      {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          kind === "bucket"
            ? { ...source, oldBoxGone: true }
            : { pointId: "selected-point", masterKey },
        ),
      },
    );
  },
);

it("finds backups before the key and reviews the exact downloaded copy", async () => {
  const { bucket, masterKey } = REVIEWED_BUCKET;
  const file = {
    kind: "file",
    prefix: "box/",
    key: "archive",
    size: 24,
    nodeId: "box",
    takenAt: "2026-12-01",
  } as const;
  const found = { backups: [file], incomplete: false };
  const transport = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(found))
    .mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            for (const part of ['{"bytes":12,"to', 'tal":24}\n{"downloaded":"held"}\n'])
              controller.enqueue(new TextEncoder().encode(part));
            controller.close();
          },
        }),
      ),
    )
    .mockResolvedValueOnce(Response.json({ sourceId: "reviewed" }));
  const api = new SetupApi("/box", transport);
  const signal = new AbortController().signal;
  const result = await api.findStorageBackups(bucket, signal);
  expect(result).toEqual({ ...found, selected: file });
  expect(result.selected).toBe(result.backups[0]);
  const progress = vi.fn();
  const choice = await api.downloadStorageBackup(bucket, file, signal, progress);
  expect(progress).toHaveBeenCalledWith(12, 24);
  expect(sameBackupFile(choice, { downloaded: "held" })).toBe(true);
  expect(sameBackupFile(choice, { downloaded: "other" })).toBe(false);
  await api.previewRestore(choice, masterKey);
  expect(
    transport.mock.calls.map(([url, init]) => [url, JSON.parse(String(init?.body)), init?.signal]),
  ).toEqual([
    ["/box/setup-api/recovery/storage", { bucket }, signal],
    [
      "/box/setup-api/recovery/storage/download",
      { bucket, prefix: file.prefix, key: file.key },
      signal,
    ],
    ["/box/setup-api/restore/preview", { file: { downloaded: "held" }, masterKey }, undefined],
  ]);
});

it.each([
  ['{"bytes":12,"total":24}\n', "server.internal"],
  ['{"error":{"code":"restore.copy_changed","params":{}}}\n', "restore.copy_changed"],
])("does not review a failed download %s", async (body, code) => {
  const api = new SetupApi("", async () => new Response(body));
  await expect(
    api.downloadStorageBackup(
      REVIEWED_BUCKET.bucket,
      { prefix: "", key: "file" },
      new AbortController().signal,
      vi.fn(),
    ),
  ).rejects.toMatchObject({ code });
});

it("keeps the box's reason when it refuses the download", async () => {
  const error = { code: "setup.request_invalid", params: { field: "bucket" } };
  const api = new SetupApi("", async () => Response.json({ error }, { status: 400 }));
  await expect(
    api.downloadStorageBackup(
      REVIEWED_BUCKET.bucket,
      { prefix: "", key: "file" },
      new AbortController().signal,
      vi.fn(),
    ),
  ).rejects.toEqual({ ...error, status: 400 });
});

it("only preselects the newest dated backup in a complete search for one box", async () => {
  const live = { kind: "live", prefix: "venue", nodeId: "box", takenAt: "2026-12-01" };
  const file = { ...live, kind: "file", takenAt: "2026-11-30", key: "archive", size: 24 };
  for (const [backups, incomplete, selected] of [
    [[live, file], false, live],
    [[live, file], true, undefined],
    [[{ ...live, takenAt: null }, file], false, undefined],
    [[live, { ...file, nodeId: "other" }], false, undefined],
    [[], false, undefined],
  ] as const) {
    const api = new SetupApi("", async () => Response.json({ backups, incomplete }));
    const result = await api.findStorageBackups(
      REVIEWED_BUCKET.bucket,
      new AbortController().signal,
    );
    expect(result.selected).toEqual(selected);
  }
});

it("reports a broken connection while reading the download", async () => {
  const api = new SetupApi(
    "",
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new TypeError("disconnected"));
          },
        }),
      ),
  );
  await expect(
    api.downloadStorageBackup(
      REVIEWED_BUCKET.bucket,
      { prefix: "", key: "file" },
      new AbortController().signal,
      vi.fn(),
    ),
  ).rejects.toMatchObject({ code: "restore.connection_interrupted" });
});
