import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { computeAmendmentHash, verifyAmendmentChain } from "./order-amendment-hash.js";
import type { AmendmentHashInput, VerifiableAmendment } from "./order-amendment-hash.js";

const DEVICE_A = "33333333-3333-4333-8333-333333333333";
const DEVICE_B = "77777777-7777-4777-8777-777777777777";

const base: AmendmentHashInput = {
  sequenceNo: 1,
  workingOrderId: "11111111-1111-4111-8111-111111111111",
  kind: "order_placed",
  actorId: "22222222-2222-4222-8222-222222222222",
  reason: null,
  capturedBySource: "device",
  capturedByDeviceId: DEVICE_A,
  capturedByNodeId: "44444444-4444-4444-8444-444444444444",
  eventAt: "2026-08-06T10:00:00.000Z",
  eventOffsetMinutes: 120,
  prevEntryHash: null,
};

describe("computeAmendmentHash", () => {
  it("is a 64-char uppercase-hex SHA-256, stable across calls", () => {
    const h = computeAmendmentHash(base);
    expect(h).toMatch(/^[0-9A-F]{64}$/);
    expect(computeAmendmentHash(base)).toBe(h);
  });

  it("commits the reason, actor and capturing node — changing any changes the hash", () => {
    const h = computeAmendmentHash(base);
    expect(computeAmendmentHash({ ...base, reason: "cancelled by customer" })).not.toBe(h);
    expect(
      computeAmendmentHash({ ...base, actorId: "55555555-5555-4555-8555-555555555555" }),
    ).not.toBe(h);
    expect(
      computeAmendmentHash({ ...base, capturedByNodeId: "66666666-6666-4666-8666-666666666666" }),
    ).not.toBe(h);
  });

  it("changes when only the source changes", () => {
    expect(
      computeAmendmentHash({ ...base, capturedBySource: "dashboard", capturedByDeviceId: null }),
    ).not.toBe(
      computeAmendmentHash({
        ...base,
        capturedBySource: "payment_check",
        capturedByDeviceId: null,
      }),
    );
  });

  it("changes when only the device changes", () => {
    expect(computeAmendmentHash({ ...base, capturedByDeviceId: DEVICE_A })).not.toBe(
      computeAmendmentHash({ ...base, capturedByDeviceId: DEVICE_B }),
    );
  });

  it("commits the sequence, kind, order, offset and predecessor — each changes the hash", () => {
    // The remaining canonical fields, so no field is silently outside the digest. One assertion per
    // field, none of them the ones above.
    const h = computeAmendmentHash(base);
    expect(computeAmendmentHash({ ...base, sequenceNo: 2 })).not.toBe(h);
    expect(
      computeAmendmentHash({ ...base, workingOrderId: "88888888-8888-4888-8888-888888888888" }),
    ).not.toBe(h);
    expect(computeAmendmentHash({ ...base, kind: "order_cancelled" })).not.toBe(h);
    expect(computeAmendmentHash({ ...base, eventOffsetMinutes: 60 })).not.toBe(h);
    expect(computeAmendmentHash({ ...base, prevEntryHash: "A".repeat(64) })).not.toBe(h);
  });

  it("hashes event_at as the instant, so an offset-only representation change is inert", () => {
    // Same instant, different string form: the hash must not move. A null
    // reason is hashed as the empty string, so a null-vs-null pair is genuinely the same content.
    const a = computeAmendmentHash(base);
    const b = computeAmendmentHash({ ...base, eventAt: "2026-08-06T11:00:00.000+01:00" });
    expect(b).toBe(a);
  });
});

describe("the canonical string the amendment hash digests", () => {
  // Each expected digest is hashed here from a canonical string written out by hand, so the case
  // pins the field names, their order and every fallback rather than echoing the function. An
  // amendment chain that no longer recomputes cannot be repaired: changing one of these strings is
  // only correct alongside a decision to re-hash every chain that exists.
  const digestOf = (canonical: string): string =>
    createHash("sha256").update(canonical, "utf8").digest("hex").toUpperCase();

  it("keeps the staff chain and encodes a missing day-close actor as an empty field", () => {
    const first = computeAmendmentHash(base);
    expect(first).toBe("6709B105BA8B3B5A8147355ADFF4383876C7885E3C52AE8F61B455F8F9CB3700");
    const job = {
      ...base,
      capturedBySource: "business_day_close",
      capturedByDeviceId: null,
    } as const;
    const second = computeAmendmentHash({ ...job, sequenceNo: 2, prevEntryHash: first });
    expect(second).toBe("D903786D35500D016A2BA54793980AACA184458B094C54E33077D1BF88A6A948");
    expect(
      computeAmendmentHash({ ...job, sequenceNo: 3, actorId: null, prevEntryHash: second }),
    ).toBe("52F45822A0A1F37C0B2C15F01A01A742EB744CFA08A751DA812F665D7659D512");
  });

  it("digests the genesis shape to the hand-built canonical string", () => {
    expect(computeAmendmentHash(base)).toBe(
      digestOf(
        "SequenceNo=1&WorkingOrderId=11111111-1111-4111-8111-111111111111&Kind=order_placed" +
          "&ActorId=22222222-2222-4222-8222-222222222222&Reason=" +
          "&CapturedBySource=device&CapturedByDeviceId=33333333-3333-4333-8333-333333333333" +
          "&CapturedByNodeId=44444444-4444-4444-8444-444444444444" +
          "&EventAtMs=1786010400000&EventOffsetMinutes=120&PrevEntryHash=",
      ),
    );
  });

  it("digests a linked entry with a reason to the hand-built canonical string", () => {
    // A reason and a predecessor that are both present, so the two fallbacks are pinned in both
    // directions.
    expect(
      computeAmendmentHash({
        ...base,
        sequenceNo: 2,
        reason: "cancelled by customer",
        prevEntryHash: "A".repeat(64),
      }),
    ).toBe(
      digestOf(
        "SequenceNo=2&WorkingOrderId=11111111-1111-4111-8111-111111111111&Kind=order_placed" +
          "&ActorId=22222222-2222-4222-8222-222222222222&Reason=cancelled by customer" +
          "&CapturedBySource=device&CapturedByDeviceId=33333333-3333-4333-8333-333333333333" +
          "&CapturedByNodeId=44444444-4444-4444-8444-444444444444" +
          `&EventAtMs=1786010400000&EventOffsetMinutes=120&PrevEntryHash=${"A".repeat(64)}`,
      ),
    );
  });

  it("hashes a missing device as an empty field", () => {
    expect(
      computeAmendmentHash({ ...base, capturedBySource: "dashboard", capturedByDeviceId: null }),
    ).toBe(
      digestOf(
        "SequenceNo=1&WorkingOrderId=11111111-1111-4111-8111-111111111111&Kind=order_placed" +
          "&ActorId=22222222-2222-4222-8222-222222222222&Reason=" +
          "&CapturedBySource=dashboard&CapturedByDeviceId=" +
          "&CapturedByNodeId=44444444-4444-4444-8444-444444444444" +
          "&EventAtMs=1786010400000&EventOffsetMinutes=120&PrevEntryHash=",
      ),
    );
  });
});

describe("verifyAmendmentChain", () => {
  it("accepts a genuine 2-entry chain and rejects content tampering", () => {
    const e1: VerifiableAmendment = {
      ...base,
      isFirstEntry: true,
      entryHash: computeAmendmentHash(base),
    };
    const c2: AmendmentHashInput = {
      ...base,
      sequenceNo: 2,
      kind: "order_cancelled",
      reason: "voided",
      prevEntryHash: e1.entryHash,
    };
    const e2: VerifiableAmendment = {
      ...c2,
      isFirstEntry: false,
      entryHash: computeAmendmentHash(c2),
    };
    expect(verifyAmendmentChain([e1, e2])).toEqual({ ok: true });
    // Tamper entry 1's reason without recomputing → hash_mismatch at seq 1.
    expect(verifyAmendmentChain([{ ...e1, reason: "tampered" }, e2])).toEqual({
      ok: false,
      reason: "hash_mismatch",
      sequenceNo: 1,
    });
    // Read-back row order is irrelevant: verify sorts by sequenceNo first, so [e2, e1] still verifies.
    // The walk is defined by the hashed sequence_no, never by ingest order.
    expect(verifyAmendmentChain([e2, e1]).ok).toBe(true);
    // A predecessor pointer aimed at the wrong hash — a splice or a reorder attempt — is a broken link.
    expect(verifyAmendmentChain([e1, { ...e2, prevEntryHash: "DEADBEEF" }])).toEqual({
      ok: false,
      reason: "broken_link",
      sequenceNo: 2,
    });
  });

  it("rejects a bare sequence_no reorder (a gap left by a removal or a duplicate)", () => {
    // Renumbering entry 2 to seq 3 without a seq-2 entry leaves a gap the position walk catches. The
    // genesis flag and the link still look locally fine, so `sequence` is the reason that must fire.
    const e1: VerifiableAmendment = {
      ...base,
      isFirstEntry: true,
      entryHash: computeAmendmentHash(base),
    };
    const c2: AmendmentHashInput = { ...base, sequenceNo: 3, prevEntryHash: e1.entryHash };
    const e2: VerifiableAmendment = {
      ...c2,
      isFirstEntry: false,
      entryHash: computeAmendmentHash(c2),
    };
    expect(verifyAmendmentChain([e1, e2])).toEqual({
      ok: false,
      reason: "sequence",
      sequenceNo: 2,
    });
  });

  it("rejects a genesis-flag lie (a non-first entry claiming to be first)", () => {
    // isFirstEntry must agree with position: exactly the first entry is first. A second entry
    // flagged first (and carrying no predecessor to keep the chaining CHECK happy) fails on genesis,
    // before the link or hash checks.
    const e1: VerifiableAmendment = {
      ...base,
      isFirstEntry: true,
      entryHash: computeAmendmentHash(base),
    };
    const c2: AmendmentHashInput = { ...base, sequenceNo: 2, prevEntryHash: null };
    const e2: VerifiableAmendment = {
      ...c2,
      isFirstEntry: true,
      entryHash: computeAmendmentHash(c2),
    };
    expect(verifyAmendmentChain([e1, e2])).toEqual({ ok: false, reason: "genesis", sequenceNo: 2 });
  });

  it("accepts the empty chain and a lone genesis entry", () => {
    expect(verifyAmendmentChain([])).toEqual({ ok: true });
    const only: VerifiableAmendment = {
      ...base,
      isFirstEntry: true,
      entryHash: computeAmendmentHash(base),
    };
    expect(verifyAmendmentChain([only])).toEqual({ ok: true });
  });
});
