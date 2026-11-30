import { REVIEWED_BUCKET } from "../widgets/test-helpers.js";
import { expect, it, vi } from "vitest";
import { SetupApi } from "./client.js";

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
  expect(await api.previewRestore(file, "archive-key", "preproduction")).toEqual(selected);
  expect(transport).toHaveBeenCalledWith("/setup-api/restore/preview", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file, masterKey: "archive-key", environment: "preproduction" }),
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
      "preproduction",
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
    const source = { bucket, masterKey, environment: "preproduction" as const };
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
