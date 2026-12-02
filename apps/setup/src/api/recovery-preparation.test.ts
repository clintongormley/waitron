import { REVIEWED_BUCKET } from "../widgets/test-helpers.js";
import { expect, it, vi } from "vitest";
import { SetupApi } from "./client.js";
const input = {
  binding: {
    module: "fiscal-verifactu",
    action: "restore",
    eventId: "browser-restore",
    sourceId: "selected-copy",
    targetNodeId: "00000000-0000-4000-8000-000000000001",
  },
  context: { selectedSourceId: "selected-copy", oldBoxGone: true, soleRecovery: true },
  nodeRecoverySecret: "node secret",
  proposal: { action: "clock-challenge" },
};
it.each([
  {
    kind: "bucket" as const,
    bucket: REVIEWED_BUCKET.bucket,
    masterKey: REVIEWED_BUCKET.masterKey,
    environment: "production" as const,
  },
  {
    kind: "cloud" as const,
    masterKey: REVIEWED_BUCKET.masterKey,
    pointId: "00000000-0000-4000-8000-000000000002",
  },
])("prepares the selected $kind through the authenticated source endpoint", async (source) => {
  const transport = vi.fn<typeof fetch>(async () => Response.json({ id: "clock-comparison" }));
  const api = new SetupApi("", transport);
  expect(await api.prepareRecovery(source, input)).toEqual({ id: "clock-comparison" });
  expect(transport).toHaveBeenCalledWith("/setup-api/recovery/preparation", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source, preparation: input }),
  });
});
it("preserves a cloud preparation refusal for the real form", async () => {
  const transport = vi.fn<typeof fetch>(async () =>
    Response.json(
      {
        error: {
          code: "setup.request_invalid",
          params: { field: "nodeRecoverySecret" },
        },
      },
      { status: 400 },
    ),
  );
  const api = new SetupApi("", transport);
  const source = {
    kind: "cloud" as const,
    masterKey: REVIEWED_BUCKET.masterKey,
    pointId: "selected-point",
  };
  await expect(api.prepareRecovery(source, input)).rejects.toEqual({
    code: "setup.request_invalid",
    params: { field: "nodeRecoverySecret" },
    status: 400,
  });
});
