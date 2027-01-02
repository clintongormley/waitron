import { CORE_MIGRATIONS, captureError, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { AppError } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  offerSwap,
  withdrawSwap,
  acceptSwap,
  decideSwap,
  listPendingSwaps,
  requestSwap,
} from "./shift-swaps.js";
import { listSwapsForPerson } from "./schedule-reads.js";
import { WorkforceBackend } from "./clocking.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import {
  insertAbsence,
  insertDraftShift,
  insertRosterVersion,
  insertShiftSwap,
  seedFixtureVenue,
  seedPerson,
} from "../test/fixtures.js";

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  setup: async (db) => {
    await seedTaxpayer(db);
    await seedFixtureVenue(db);
  },
});

function run<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

async function codeOfRejection(fn: () => Promise<unknown>): Promise<string | undefined> {
  const error = await captureError(fn);
  return error instanceof AppError ? error.code : `not an AppError: ${String(error)}`;
}

async function twoPeopleAndAShift(period?: string): Promise<{
  requester: string;
  toPerson: string;
  fromShift: string;
  rosterVersionId: string;
}> {
  const requester = await seedPerson(suite.db, `req-${crypto.randomUUID()}`);
  const toPerson = await seedPerson(suite.db, `to-${crypto.randomUUID()}`);
  const date = period ?? "2026-01-01";
  const rosterVersionId =
    period === undefined
      ? await insertRosterVersion(suite.db, { periodStart: "2025-12-29", periodEnd: "2026-01-04" })
      : await run((tx) => new WorkforceBackend().createRosterVersion(tx, { period }));
  const fromShift = await insertDraftShift(suite.db, {
    personId: requester,
    rosterVersionId,
    startsAt: `${date}T09:00:00Z`,
    endsAt: `${date}T17:00:00Z`,
  });
  return { requester, toPerson, fromShift, rosterVersionId };
}

beforeEach(() => {
  vi.setSystemTime(new Date("2025-12-01T10:00:00Z"));
  return () => {
    vi.useRealTimers();
  };
});

describe("requests to anybody", () => {
  async function ask(period: string) {
    const { requester, toPerson, fromShift, rosterVersionId } = await twoPeopleAndAShift(period);
    await run((tx) => new WorkforceBackend().publishRoster(tx, { versionId: rosterVersionId }));
    const requestId = await run((tx) =>
      requestSwap(tx, {
        requestedByPersonId: requester,
        fromShiftId: fromShift,
        toPersonId: null,
        toShiftId: null,
      }),
    );
    const offer = (personId: string) =>
      run((tx) => offerSwap(tx, { requestId, personId, toShiftId: null }));
    return { requester, toPerson, fromShift, requestId, offer };
  }

  it("lets Pat cover Friday after the Monday shift Pat offered has started", async () => {
    const { requester, toPerson, fromShift, rosterVersionId } =
      await twoPeopleAndAShift("2027-03-08");
    await suite.db.run(
      sql`update shifts set starts_at='2027-03-12T09:00:00Z',ends_at='2027-03-12T17:00:00Z' where id=${fromShift}`,
    );
    const toShiftId = await insertDraftShift(suite.db, {
      personId: toPerson,
      rosterVersionId,
      startsAt: "2027-03-08T09:00:00Z",
      endsAt: "2027-03-08T17:00:00Z",
    });
    await run((tx) => new WorkforceBackend().publishRoster(tx, { versionId: rosterVersionId }));
    expect(
      await codeOfRejection(() =>
        run((tx) =>
          requestSwap(tx, {
            requestedByPersonId: requester,
            fromShiftId: fromShift,
            toPersonId: null,
            toShiftId,
          }),
        ),
      ),
    ).toBe("management.request_invalid");
    const requestId = await run((tx) =>
      requestSwap(tx, {
        requestedByPersonId: requester,
        fromShiftId: fromShift,
        toPersonId: null,
        toShiftId: null,
      }),
    );
    await run((tx) => offerSwap(tx, { requestId, personId: toPerson, toShiftId }));
    vi.setSystemTime(new Date("2027-03-08T09:00:00Z"));
    const replacement = await run((tx) =>
      offerSwap(tx, { requestId, personId: toPerson, toShiftId: null }),
    );
    expect(await run((tx) => listSwapsForPerson(tx, { personId: requester }))).toMatchObject([
      { id: requestId, offers: [{ id: replacement }] },
    ]);
    await run((tx) => withdrawSwap(tx, { personId: requester, swapId: requestId }));
  });

  it("only the asker can choose one offer for a manager to decide", async () => {
    const { requester, toPerson, requestId, offer, fromShift } = await ask("2027-02-01");
    const other = await seedPerson(suite.db, "alternative");
    const accept = (swapId: string, acceptingPersonId: string) =>
      run((tx) => acceptSwap(tx, { swapId, acceptingPersonId }));
    expect(await codeOfRejection(() => offer(requester))).toBe("swap.not_permitted");
    const first = await offer(toPerson);
    expect(await codeOfRejection(() => offer(toPerson))).toBe("swap.not_acceptable");
    const second = await offer(other);
    expect(await codeOfRejection(() => accept(first, toPerson))).toBe("swap.not_permitted");
    await accept(second, requester);
    expect(
      await codeOfRejection(() =>
        run((tx) => withdrawSwap(tx, { swapId: first, personId: toPerson })),
      ),
    ).toBe("swap.not_found");
    expect(await codeOfRejection(() => accept(first, requester))).toBe("swap.not_found");
    expect(await codeOfRejection(() => offer(toPerson))).toBe("swap.not_found");
    expect((await run(listPendingSwaps)).filter((r) => r.fromShiftId === fromShift)).toMatchObject([
      { id: second, toPersonId: other },
    ]);
    expect(
      (
        await suite.db.execute(sql`select id, status, request_id from shift_swaps
      where from_shift_id = ${fromShift} order by status`)
      ).rows,
    ).toEqual([
      { id: second, status: "accepted", request_id: null },
      { id: first, status: "rejected", request_id: requestId },
    ]);
  });

  it("refuses an offer if the asker has since been suspended", async () => {
    const { requester, toPerson, requestId, offer } = await ask("2027-02-15");
    await suite.db.execute(sql`update persons set status = 'suspended' where id = ${requester}`);
    expect(await codeOfRejection(() => offer(toPerson))).toBe("swap.suspended");
    await run((tx) => withdrawSwap(tx, { swapId: requestId, personId: requester }));
  });

  it("lets a colleague withdraw and offer again, then removes all replies with the request", async () => {
    const { requester, toPerson, requestId, offer } = await ask("2027-02-08");
    const withdraw = (swapId: string, personId: string) =>
      run((tx) => withdrawSwap(tx, { swapId, personId }));
    const first = await offer(toPerson);
    expect(await codeOfRejection(() => withdraw(first, requester))).toBe("swap.not_permitted");
    expect(await codeOfRejection(() => withdraw(requestId, toPerson))).toBe("swap.not_permitted");
    await withdraw(first, toPerson);
    const second = await offer(toPerson);
    await withdraw(requestId, requester);
    expect(await codeOfRejection(() => withdraw(second, toPerson))).toBe("swap.not_found");
    expect(await codeOfRejection(() => offer(toPerson))).toBe("swap.not_found");
  });
});

describe("requestSwap", () => {
  it("creates a requested swap for a give-away (no return shift)", async () => {
    const { requester, toPerson, fromShift, rosterVersionId } =
      await twoPeopleAndAShift("2026-01-05");
    await run((tx) => new WorkforceBackend().publishRoster(tx, { versionId: rosterVersionId }));
    const swapId = await run((tx) =>
      requestSwap(tx, {
        requestedByPersonId: requester,
        fromShiftId: fromShift,
        toPersonId: toPerson,
        toShiftId: null,
      }),
    );
    const rows = await suite.db.execute<{ status: string; to_shift_id: string | null }>(sql`
      select status, to_shift_id from shift_swaps where id = ${swapId}`);
    expect(rows.rows[0]).toEqual({ status: "requested", to_shift_id: null });
  });

  it("creates a swap that offers a return shift", async () => {
    const { requester, toPerson, fromShift, rosterVersionId } =
      await twoPeopleAndAShift("2026-01-12");
    const returnShift = await insertDraftShift(suite.db, {
      personId: toPerson,
      rosterVersionId,
      startsAt: "2026-01-13T09:00:00Z",
      endsAt: "2026-01-13T17:00:00Z",
    });
    await run((tx) => new WorkforceBackend().publishRoster(tx, { versionId: rosterVersionId }));
    const swapId = await run((tx) =>
      requestSwap(tx, {
        requestedByPersonId: requester,
        fromShiftId: fromShift,
        toPersonId: toPerson,
        toShiftId: returnShift,
      }),
    );
    const rows = await suite.db.execute<{ to_shift_id: string | null }>(
      sql`select to_shift_id from shift_swaps where id = ${swapId}`,
    );
    expect(rows.rows[0]!.to_shift_id).toBe(returnShift);
    const otherOffer = await insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: fromShift,
      toPersonId: toPerson,
      status: "accepted",
    });
    const rival = await insertShiftSwap(suite.db, {
      requestedByPersonId: toPerson,
      fromShiftId: returnShift,
      toPersonId: requester,
    });
    await run((tx) => acceptSwap(tx, { swapId, acceptingPersonId: toPerson }));
    await run((tx) =>
      decideSwap(tx, { swapId, decision: "approved", decidedByPersonId: requester }),
    );
    const owners = await suite.db.execute(sql`
      select person_id from shifts where roster_version_id = ${rosterVersionId} order by starts_at`);
    expect(owners.rows).toEqual([{ person_id: toPerson }, { person_id: requester }]);
    expect(
      (
        await suite.db.execute(
          sql`select id from shift_swaps where id in (${rival}, ${otherOffer})`,
        )
      ).rows,
    ).toEqual([]);
  });

  it("checks the earlier return shift at every step and refuses a changed owner", async () => {
    const { requester, toPerson, fromShift, rosterVersionId } =
      await twoPeopleAndAShift("2026-06-02");
    const startsAt = "2026-06-01T09:00:00Z";
    const toShiftId = await insertDraftShift(suite.db, {
      personId: toPerson,
      rosterVersionId,
      startsAt,
      endsAt: "2026-06-01T17:00:00Z",
    });
    await run((tx) => new WorkforceBackend().publishRoster(tx, { versionId: rosterVersionId }));
    const offer = () =>
      run((tx) =>
        requestSwap(tx, {
          requestedByPersonId: requester,
          fromShiftId: fromShift,
          toPersonId: toPerson,
          toShiftId,
        }),
      );
    const swapId = await offer();
    const accept = () => run((tx) => acceptSwap(tx, { swapId, acceptingPersonId: toPerson }));
    const approve = () =>
      run((tx) => decideSwap(tx, { swapId, decision: "approved", decidedByPersonId: requester }));
    const disable = (id: string) =>
      suite.db.execute(sql`update persons set status = 'suspended' where id = ${id}`);
    const enable = (id: string) =>
      suite.db.execute(sql`update persons set status = 'active' where id = ${id}`);
    await disable(toPerson);
    await expect(offer()).rejects.toMatchObject({ code: "swap.suspended" });
    await expect(accept()).rejects.toMatchObject({ code: "swap.suspended" });
    await enable(toPerson);
    const before = Date.parse(startsAt) - 1;
    vi.setSystemTime(new Date(startsAt));
    await expect(offer()).rejects.toMatchObject({ code: "swap.started" });
    await expect(accept()).rejects.toMatchObject({ code: "swap.started" });
    vi.setSystemTime(before);
    await accept();
    vi.setSystemTime(new Date(startsAt));
    expect.soft((await run(listPendingSwaps)).map(({ id }) => id)).not.toContain(swapId);
    for (const personId of [requester, toPerson]) {
      expect.soft(await run((tx) => listSwapsForPerson(tx, { personId }))).toEqual([]);
    }
    await expect(approve()).rejects.toMatchObject({ code: "swap.started" });
    vi.setSystemTime(before);
    for (const id of [requester, toPerson]) {
      await disable(id);
      await expect(approve()).rejects.toMatchObject({ code: "swap.suspended" });
      await enable(id);
    }
    await suite.db.execute(sql`update shifts set person_id = ${requester} where id = ${toShiftId}`);
    await expect(approve()).rejects.toMatchObject({ code: "swap.not_found" });
    expect(
      (await suite.db.execute(sql`select person_id from shifts where id = ${fromShift}`)).rows,
    ).toEqual([{ person_id: requester }]);
    expect((await run(listPendingSwaps)).some((row) => row.id === swapId)).toBe(true);
  });

  it("refuses new offers for the draft, its published original and a superseded shift", async () => {
    const { requester, toPerson, fromShift, rosterVersionId } =
      await twoPeopleAndAShift("2026-01-26");
    const backend = new WorkforceBackend();
    const offer = (fromShiftId: string) =>
      run((tx) =>
        requestSwap(tx, {
          requestedByPersonId: requester,
          toPersonId: toPerson,
          fromShiftId,
          toShiftId: null,
        }),
      );
    await expect(offer(fromShift)).rejects.toMatchObject({ code: "swap.shift_unavailable" });
    await run((tx) => backend.publishRoster(tx, { versionId: rosterVersionId }));
    const draft = await run((tx) =>
      backend.copyPublishedToDraft(tx, { versionId: rosterVersionId }),
    );
    await expect(offer(fromShift)).rejects.toMatchObject({ code: "swap.shift_unavailable" });
    await run((tx) => backend.publishRoster(tx, { versionId: draft.versionId }));
    await expect(offer(fromShift)).rejects.toMatchObject({ code: "swap.shift_unavailable" });
  });

  it("pauses an exchange when only the return shift's week has a draft", async () => {
    const { requester, toPerson, fromShift, rosterVersionId } =
      await twoPeopleAndAShift("2026-02-02");
    const returnVersionId = await insertRosterVersion(suite.db, {
      periodStart: "2026-02-09",
      periodEnd: "2026-02-15",
    });
    const toShiftId = await insertDraftShift(suite.db, {
      personId: toPerson,
      rosterVersionId: returnVersionId,
      startsAt: "2026-02-09T09:00:00Z",
      endsAt: "2026-02-09T17:00:00Z",
    });
    const backend = new WorkforceBackend();
    await run((tx) => backend.publishRoster(tx, { versionId: rosterVersionId }));
    await run((tx) => backend.publishRoster(tx, { versionId: returnVersionId }));
    const offer = () =>
      run((tx) =>
        requestSwap(tx, {
          requestedByPersonId: requester,
          toPersonId: toPerson,
          fromShiftId: fromShift,
          toShiftId,
        }),
      );
    const swapId = await offer();
    const draft = await run((tx) =>
      backend.copyPublishedToDraft(tx, { versionId: returnVersionId }),
    );
    await expect(offer()).rejects.toMatchObject({ code: "swap.shift_unavailable" });
    const accept = () => run((tx) => acceptSwap(tx, { swapId, acceptingPersonId: toPerson }));
    await expect(accept()).rejects.toMatchObject({ code: "swap.shift_unavailable" });
    await run((tx) => backend.publishRoster(tx, { versionId: draft.versionId }));
    await accept();
    const pending = async () => (await run(listPendingSwaps)).find(({ id }) => id === swapId);
    expect(await pending()).toMatchObject({
      status: "accepted",
      toShiftId: draft.shiftIds.get(toShiftId),
    });
    const nextDraft = await run((tx) =>
      backend.copyPublishedToDraft(tx, { versionId: draft.versionId }),
    );
    const approve = () =>
      run((tx) => decideSwap(tx, { swapId, decision: "approved", decidedByPersonId: requester }));
    await expect(approve()).rejects.toMatchObject({ code: "swap.shift_unavailable" });
    expect(await pending()).toMatchObject({ status: "accepted", paused: true });
    await run((tx) => backend.publishRoster(tx, { versionId: nextDraft.versionId }));
    expect(await pending()).toMatchObject({ status: "accepted", paused: false });
    await approve();
    expect(await pending()).toBeUndefined();
  });

  it("throws shift.not_found when the offered from_shift does not exist", async () => {
    const { requester, toPerson } = await twoPeopleAndAShift();
    const code = await codeOfRejection(() =>
      run((tx) =>
        requestSwap(tx, {
          requestedByPersonId: requester,
          fromShiftId: crypto.randomUUID(),
          toPersonId: toPerson,
          toShiftId: null,
        }),
      ),
    );
    expect(code).toBe("shift.not_found");
  });

  it("throws swap.not_permitted when the requester does not own the from_shift", async () => {
    const { toPerson, fromShift } = await twoPeopleAndAShift();
    const intruder = await seedPerson(suite.db, `intr-${crypto.randomUUID()}`);
    const code = await codeOfRejection(() =>
      run((tx) =>
        requestSwap(tx, {
          requestedByPersonId: intruder,
          fromShiftId: fromShift,
          toPersonId: toPerson,
          toShiftId: null,
        }),
      ),
    );
    expect(code).toBe("swap.not_permitted");
  });

  it("throws shift.not_found when a supplied to_shift does not exist", async () => {
    const { requester, toPerson, fromShift } = await twoPeopleAndAShift();
    const code = await codeOfRejection(() =>
      run((tx) =>
        requestSwap(tx, {
          requestedByPersonId: requester,
          fromShiftId: fromShift,
          toPersonId: toPerson,
          toShiftId: crypto.randomUUID(),
        }),
      ),
    );
    expect(code).toBe("shift.not_found");
  });

  it("throws swap.return_shift_not_owned when a supplied to_shift is not owned by the to_person", async () => {
    // The return shift belongs to a THIRD person, not `toPerson`.
    const { requester, toPerson, fromShift } = await twoPeopleAndAShift();
    const thirdPerson = await seedPerson(suite.db, `third-${crypto.randomUUID()}`);
    const foreignReturnShift = await insertDraftShift(suite.db, {
      personId: thirdPerson,
    });
    const code = await codeOfRejection(() =>
      run((tx) =>
        requestSwap(tx, {
          requestedByPersonId: requester,
          fromShiftId: fromShift,
          toPersonId: toPerson,
          toShiftId: foreignReturnShift,
        }),
      ),
    );
    expect(code).toBe("swap.return_shift_not_owned");
  });

  async function unknownToPersonRefusal(toShiftId: (requester: string) => Promise<string | null>) {
    const { requester, fromShift } = await twoPeopleAndAShift();
    const toShift = await toShiftId(requester);
    const error = await captureError(() =>
      run((tx) =>
        requestSwap(tx, {
          requestedByPersonId: requester,
          fromShiftId: fromShift,
          toPersonId: crypto.randomUUID(),
          toShiftId: toShift,
        }),
      ),
    );
    const written = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from shift_swaps where from_shift_id = ${fromShift}`,
    );
    return {
      refusal:
        error instanceof AppError
          ? { code: error.code, params: error.params }
          : `not an AppError: ${String(error)}`,
      written: Number(written.rows[0]!.n),
    };
  }

  it("refuses a give-away to a toPersonId that names no person — management.request_invalid, no row written", async () => {
    expect(await unknownToPersonRefusal(async () => null)).toEqual({
      refusal: { code: "management.request_invalid", params: { field: "toPersonId" } },
      written: 0,
    });
  });

  it("refuses an unknown toPersonId beside a real toShiftId — management.request_invalid, no row written", async () => {
    const result = await unknownToPersonRefusal(async () => {
      const other = await seedPerson(suite.db, `other-${crypto.randomUUID()}`);
      return insertDraftShift(suite.db, { personId: other });
    });
    expect(result).toEqual({
      refusal: { code: "management.request_invalid", params: { field: "toPersonId" } },
      written: 0,
    });
  });

  it("refuses an unknown toPersonId beside an unknown toShiftId — management.request_invalid, not shift.not_found", async () => {
    expect(await unknownToPersonRefusal(async () => crypto.randomUUID())).toEqual({
      refusal: { code: "management.request_invalid", params: { field: "toPersonId" } },
      written: 0,
    });
  });
});

describe("acceptSwap", () => {
  it("lets the offered person accept, moving the swap to accepted", async () => {
    const { requester, toPerson, fromShift, rosterVersionId } =
      await twoPeopleAndAShift("2026-01-19");
    await run((tx) => new WorkforceBackend().publishRoster(tx, { versionId: rosterVersionId }));
    const swapId = await insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: fromShift,
      toPersonId: toPerson,
    });
    await run((tx) => acceptSwap(tx, { swapId, acceptingPersonId: toPerson }));
    const rows = await suite.db.execute<{ status: string }>(
      sql`select status from shift_swaps where id = ${swapId}`,
    );
    expect(rows.rows[0]!.status).toBe("accepted");
  });

  it("throws swap.not_found for a swap that does not exist", async () => {
    const code = await codeOfRejection(() =>
      run((tx) =>
        acceptSwap(tx, {
          swapId: crypto.randomUUID(),
          acceptingPersonId: crypto.randomUUID(),
        }),
      ),
    );
    expect(code).toBe("swap.not_found");
  });

  it("throws swap.not_permitted when someone other than the offered person accepts", async () => {
    const { requester, toPerson, fromShift } = await twoPeopleAndAShift();
    const stranger = await seedPerson(suite.db, `str-${crypto.randomUUID()}`);
    const swapId = await insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: fromShift,
      toPersonId: toPerson,
    });
    const code = await codeOfRejection(() =>
      run((tx) => acceptSwap(tx, { swapId, acceptingPersonId: stranger })),
    );
    expect(code).toBe("swap.not_permitted");
  });

  it.each(["accepted", "approved", "rejected"] as const)(
    "throws swap.not_acceptable when the to_person accepts a swap already in '%s' state",
    async (status) => {
      // The swap exists and the acceptor is its to_person: only the state is wrong.
      const { requester, toPerson, fromShift } = await twoPeopleAndAShift();
      const swapId = await insertShiftSwap(suite.db, {
        requestedByPersonId: requester,
        fromShiftId: fromShift,
        toPersonId: toPerson,
        status,
      });
      const code = await codeOfRejection(() =>
        run((tx) => acceptSwap(tx, { swapId, acceptingPersonId: toPerson })),
      );
      expect(code).toBe("swap.not_acceptable");
    },
  );

  it("checks IDENTITY before STATE — a non-recipient accepting an already-accepted swap gets swap.not_permitted", async () => {
    // Identity is screened before state, so a non-recipient never learns the swap's state.
    const { requester, toPerson, fromShift } = await twoPeopleAndAShift();
    const stranger = await seedPerson(suite.db, `str-${crypto.randomUUID()}`);
    const swapId = await insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: fromShift,
      toPersonId: toPerson,
      status: "accepted",
    });
    const code = await codeOfRejection(() =>
      run((tx) => acceptSwap(tx, { swapId, acceptingPersonId: stranger })),
    );
    expect(code).toBe("swap.not_permitted");
  });
});

describe("decideSwap", () => {
  it.each(["outgoing", "return"])(
    "refuses the %s shift on its recipient's approved local day off",
    async (side) => {
      const { requester, toPerson, fromShift, rosterVersionId } =
        await twoPeopleAndAShift("2027-01-04");
      const toShiftId = await insertDraftShift(suite.db, {
        personId: toPerson,
        rosterVersionId,
        startsAt: "2027-01-04T23:30:00Z",
        startsOffsetMinutes: 60,
        endsAt: "2027-01-05T05:00:00Z",
      });
      await run((tx) => new WorkforceBackend().publishRoster(tx, { versionId: rosterVersionId }));
      const swapId = await insertShiftSwap(suite.db, {
        requestedByPersonId: requester,
        fromShiftId: fromShift,
        toPersonId: toPerson,
        toShiftId,
        status: "accepted",
      });
      const date = side === "return" ? "2027-01-05" : "2027-01-04";
      const personId = side === "return" ? requester : toPerson;
      await insertAbsence(suite.db, { personId, startsOn: date, endsOn: date, status: "approved" });
      const decide = (decision: "approved" | "rejected") =>
        run((tx) => decideSwap(tx, { swapId, decision, decidedByPersonId: null }));
      await expect(decide("approved")).rejects.toMatchObject({ code: "swap.on_leave" });
      await decide("rejected");
    },
  );

  async function acceptedSwap(period: string): Promise<string> {
    const { requester, toPerson, fromShift, rosterVersionId } = await twoPeopleAndAShift(period);
    await run((tx) => new WorkforceBackend().publishRoster(tx, { versionId: rosterVersionId }));
    return insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: fromShift,
      toPersonId: toPerson,
      status: "accepted",
    });
  }

  it("approves an accepted swap, stamping the decider and decided_at", async () => {
    const swapId = await acceptedSwap("2026-04-13");
    const decider = await seedPerson(suite.db, `mgr-${crypto.randomUUID()}`);
    await run((tx) => decideSwap(tx, { swapId, decision: "approved", decidedByPersonId: decider }));
    const rows = await suite.db.execute<{
      status: string;
      decided_by_person_id: string | null;
      decided_at: string | null;
    }>(sql`select status, decided_by_person_id, decided_at from shift_swaps where id = ${swapId}`);
    expect(rows.rows[0]!.status).toBe("approved");
    expect(rows.rows[0]!.decided_by_person_id).toBe(decider);
    expect(rows.rows[0]!.decided_at).not.toBeNull();
  });

  it("rejects an accepted swap (decision 'rejected')", async () => {
    const swapId = await acceptedSwap("2026-04-20");
    await run((tx) => decideSwap(tx, { swapId, decision: "rejected", decidedByPersonId: null }));
    const rows = await suite.db.execute<{ status: string }>(
      sql`select status from shift_swaps where id = ${swapId}`,
    );
    expect(rows.rows[0]!.status).toBe("rejected");
  });

  it("throws swap.not_found for a swap that does not exist", async () => {
    const code = await codeOfRejection(() =>
      run((tx) =>
        decideSwap(tx, {
          swapId: crypto.randomUUID(),
          decision: "approved",
          decidedByPersonId: null,
        }),
      ),
    );
    expect(code).toBe("swap.not_found");
  });

  it("throws swap.not_decidable for a REQUESTED swap (not yet accepted)", async () => {
    const requester = await seedPerson(suite.db, `r-${crypto.randomUUID()}`);
    const toPerson = await seedPerson(suite.db, `t-${crypto.randomUUID()}`);
    const fromShift = await insertDraftShift(suite.db, {
      personId: requester,
    });
    const swapId = await insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: fromShift,
      toPersonId: toPerson,
      status: "requested",
    });
    const code = await codeOfRejection(() =>
      run((tx) => decideSwap(tx, { swapId, decision: "approved", decidedByPersonId: null })),
    );
    expect(code).toBe("swap.not_decidable");
  });

  it("throws swap.not_decidable for an already-approved swap (terminal state)", async () => {
    const swapId = await acceptedSwap("2026-04-27");
    await run((tx) => decideSwap(tx, { swapId, decision: "approved", decidedByPersonId: null }));
    const code = await codeOfRejection(() =>
      run((tx) => decideSwap(tx, { swapId, decision: "rejected", decidedByPersonId: null })),
    );
    expect(code).toBe("swap.not_decidable");
  });
});

describe("listPendingSwaps", () => {
  it("returns only accepted swaps, ordered by created_at", async () => {
    // The queue reads every swap in the shared database, so clear the earlier tests' rows.
    await suite.db.execute(sql`delete from shift_swaps`);
    const requester = await seedPerson(suite.db, `lr-${crypto.randomUUID()}`);
    const toPerson = await seedPerson(suite.db, `lt-${crypto.randomUUID()}`);
    const s1 = await insertDraftShift(suite.db, {
      personId: requester,
    });
    const offered = {
      startsAt: "2026-03-02T21:00:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-03-03T01:00:00Z",
      endsOffsetMinutes: 60,
    };
    const returned = {
      startsAt: "2026-03-04T08:30:00Z",
      startsOffsetMinutes: 120,
      endsAt: "2026-03-04T13:00:00Z",
      endsOffsetMinutes: 120,
    };
    const s2 = await insertDraftShift(suite.db, { personId: requester, ...offered });
    const returnShift = await insertDraftShift(suite.db, { personId: toPerson, ...returned });
    const s3 = await insertDraftShift(suite.db, {
      personId: requester,
    });
    // Inserted out of created_at order, so `order by created_at` is what puts the early one first.
    const acceptedLate = await insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: s1,
      toPersonId: toPerson,
      status: "accepted",
      createdAt: "2026-03-02T10:00:00Z",
    });
    const acceptedEarly = await insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: s2,
      toPersonId: toPerson,
      toShiftId: returnShift,
      status: "accepted",
      createdAt: "2026-03-01T10:00:00Z",
    });
    await insertShiftSwap(suite.db, {
      requestedByPersonId: requester,
      fromShiftId: s3,
      toPersonId: toPerson,
      status: "requested",
    });
    const rows = await withTransaction(suite.db, (tx) => listPendingSwaps(tx));
    expect(rows.map((r) => r.id)).toEqual([acceptedEarly, acceptedLate]);
    expect(rows.map((r) => r.createdAt)).toEqual(["2026-03-01T10:00:00Z", "2026-03-02T10:00:00Z"]);
    expect(rows.map((r) => r.status)).toEqual(["accepted", "accepted"]);
    expect(rows[0]!.requestedByPersonId).toBe(requester);
    expect(rows[0]!.fromShiftId).toBe(s2);
    expect(rows[0]).toMatchObject({
      toShiftId: returnShift,
      fromShift: offered,
      toShift: returned,
    });
    expect(rows[1]).toHaveProperty("toShift", null);
  });
});
