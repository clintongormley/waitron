import { expect, it } from "vitest";
import { GO_LIVE_DOCUMENTS } from "./go-live-settings.js";

const changed = (module: string, doc: object, sameTaxpayer = true) =>
  GO_LIVE_DOCUMENTS.find(({ definition }) => definition.module === module)!.change!(doc, {
    today: "2026-12-26",
    sessionId: "0000000a-0000-4000-8000-000000000000",
    sameTaxpayer,
  });
const kept = {
  revision: "0000000b-0000-4000-8000-000000000000",
  writtenAt: "2026-01-01T00:00:00.000Z",
  enabled: true,
  destinations: [{ id: "stick", kind: "local-fs", dir: "/backups" }],
  schedule: { times: ["04:00"] },
  retention: { count: 7, days: 30 },
};
const archive = { ...kept, cloud: true, restoredAt: "2026-01-02T00:00:00.000Z" };
const stream = { endpoint: null, region: "eu-west-1", bucket: "copies", prefix: "" };

it("switches Stripe off, and every provider for another tax ID", () => {
  const doc = { providers: { sumup: true }, tipsEnabled: true };
  expect(changed("payments", doc)).toEqual({ ...doc, providers: { sumup: true, stripe: false } });
  const off = { sumup: false, stripe: false };
  expect(changed("payments", doc, false)).toEqual({ ...doc, providers: off });
});

it("keeps backup places, times and counts, and nothing about Cloud or a restore", () => {
  const live = changed("backup", { archive, stream }) as { archive: typeof archive };
  expect(live).toEqual({
    archive: { ...kept, revision: expect.any(String), writtenAt: expect.any(String) },
    stream,
  });
  expect(live.archive.revision).not.toBe(archive.revision);
  expect(live.archive.writtenAt > archive.writtenAt).toBe(true);
});

it("brings no schedule when Cloud was its only place", () => {
  const cloudOnly = { ...archive, destinations: [] };
  expect(changed("backup", { archive: cloudOnly, stream })).toEqual({ archive: null, stream });
  expect(changed("backup", { archive: cloudOnly, stream: null })).toBeUndefined();
});
