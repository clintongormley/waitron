import { CORE_MIGRATIONS, outgoingMail, withTransaction } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { expect, it, vi } from "vitest";
import type { CloudEmail } from "./cloud-email.js";
import { paidMailResume, retryPaidMail, type PaidMailRetryDeps } from "./paid-mail-retry.js";

const venue = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const failedAt = "2026-12-01T10:00:00.000Z";
const recipient = "buyer@example.test";
const sourceId = "e9c7d27b-0fb1-4566-a400-9f3a5b88af45";
const message: CloudEmail = {
  class: "invoice",
  recipient,
  displayName: "Bistro",
  locale: "en-GB",
  timeZone: "Europe/Madrid",
  expiresAt: "2026-12-04T10:00:00.000Z",
  facts: { invoiceNumber: "F/1", invoiceType: "F1", total: "12.00", duplicate: true },
  pdf: { filename: "F-1.pdf", bytes: Buffer.from("%PDF-1.7") },
};

async function setup() {
  const actor = await seedPerson(venue.db);
  await withTransaction(venue.db, (tx) =>
    tx.insert(outgoingMail).values({
      seq: 1,
      kind: "invoice",
      dedupeKey: "invoice:original",
      recipient,
      claimToken: sourceId,
      queuedAt: failedAt,
      claimedAt: failedAt,
      nextAttemptAt: failedAt,
      notAfter: "2026-12-02T10:00:00.000Z",
      status: "sent",
      finishedAt: failedAt,
    }),
  );
  const send = vi.fn().mockResolvedValue({ status: "queued" });
  const deps = {
    open: vi.fn().mockResolvedValue({
      entry: { messageId: sourceId, class: "invoice", reason: "hard_bounce", failedAt },
      send,
    }),
    check: vi.fn().mockResolvedValue({ status: "unknown" }),
    assertPrimary: async () => {},
    allowed: vi.fn().mockResolvedValue(true),
    now: () => new Date("2026-12-03T10:00:00.000Z"),
    available: () => async () => true,
    prepare: vi.fn<PaidMailRetryDeps["prepare"]>().mockResolvedValue(message),
  } satisfies PaidMailRetryDeps;
  return { deps, send, retry: () => retryPaidMail(venue.db, deps, sourceId, recipient, actor) };
}

it("keeps a second retry from resending an invoice already accepted by Cloud", async () => {
  const { deps, send, retry } = await setup();
  await expect(retry()).resolves.toEqual({ status: "queued" });
  await expect(retry()).resolves.toEqual({ status: "already_queued" });
  expect(send).toHaveBeenCalledOnce();
  expect(deps.check).not.toHaveBeenCalled();
});

it.each([
  "no source",
  "relay disabled",
  "grant withdrawn",
  "different recipient",
  "disabled before queueing",
])("refuses to queue a replacement email after %s", async (change) => {
  const { deps, send, retry } = await setup();
  if (change === "no source") await withTransaction(venue.db, (tx) => tx.delete(outgoingMail));
  if (change === "relay disabled") deps.allowed.mockResolvedValue(false);
  if (change === "grant withdrawn") deps.open.mockResolvedValue(null);
  if (change === "different recipient") {
    deps.prepare.mockResolvedValue({ ...message, recipient: "other@example.test" });
  }
  if (change === "disabled before queueing")
    deps.allowed.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

  await expect(retry()).rejects.toMatchObject({ code: "email.retry_unavailable" });
  if (change === "relay disabled") expect(deps.open).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  const rows = await venue.db.select({ dedupeKey: outgoingMail.dedupeKey }).from(outgoingMail);
  expect(rows).toEqual(change === "no source" ? [] : [{ dedupeKey: "invoice:original" }]);
});

it("asks Cloud to resume paid email while this box may send it", async () => {
  const { deps } = await setup();
  const resume = vi.fn().mockResolvedValue({ status: "resumed" });
  await expect(paidMailResume(venue.db, deps, resume)("pause-1")).resolves.toEqual({
    status: "resumed",
  });
  expect(resume.mock.calls).toEqual([["pause-1"]]);
});

it.each(["the relay is disabled", "this box is not the primary"])(
  "asks Cloud nothing about paused paid email when %s",
  async (reason) => {
    const { deps } = await setup();
    const resume = vi.fn();
    const notPrimary = new Error("not the primary");
    if (reason === "the relay is disabled") deps.allowed.mockResolvedValue(false);
    else deps.assertPrimary = () => Promise.reject(notPrimary);
    await expect(paidMailResume(venue.db, deps, resume)("pause-1")).rejects.toMatchObject(
      reason === "the relay is disabled" ? { code: "cloud.unavailable" } : notPrimary,
    );
    expect(resume).not.toHaveBeenCalled();
  },
);
