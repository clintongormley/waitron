import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { authorityForRoles, createPinThrottle } from "@waitron/identity";
import { openSession, seedPerson, seedSessionDevice } from "@waitron/identity/test/fixtures.js";
import { AppError } from "@waitron/shared";
import {
  authorizeRefund,
  ownRepeatAdmitted,
  refundPermission,
  type RefundOf,
} from "./refund-permission.js";

const suite = useVenueDb({ resetPerTest: false, migrations: [CORE_MIGRATIONS] });

const rows: [RefundOf, "payment.take" | "sale.refund"][] = [];
for (const payout of ["card", "cash"] as const)
  for (const paidBy of ["card", "cash"] as const)
    for (const manual of [false, true])
      for (const receivedOnEarlierDay of [false, true])
        rows.push([
          { payout, paidBy, manual, receivedOnEarlierDay },
          manual ||
          (paidBy === "card" && payout === "cash") ||
          (payout === "cash" && receivedOnEarlierDay)
            ? "sale.refund"
            : "payment.take",
        ]);

describe("refundPermission", () => {
  it("requires cash refund rights for a tip today, leaving a return to the card unchanged", () => {
    const today = { manual: false, receivedOnEarlierDay: false, includesTip: true };
    expect(refundPermission({ ...today, paidBy: "cash", payout: "cash" })).toBe("sale.refund");
    expect(refundPermission({ ...today, paidBy: "card", payout: "card" })).toBe("payment.take");
  });

  it("covers every combination once", () => {
    expect(new Set(rows.map(([of]) => JSON.stringify(of))).size).toBe(16);
    expect(rows.filter(([, permission]) => permission === "payment.take")).toEqual([
      [
        { payout: "card", paidBy: "card", manual: false, receivedOnEarlierDay: false },
        "payment.take",
      ],
      [
        { payout: "card", paidBy: "card", manual: false, receivedOnEarlierDay: true },
        "payment.take",
      ],
      [
        { payout: "card", paidBy: "cash", manual: false, receivedOnEarlierDay: false },
        "payment.take",
      ],
      [
        { payout: "card", paidBy: "cash", manual: false, receivedOnEarlierDay: true },
        "payment.take",
      ],
      [
        { payout: "cash", paidBy: "cash", manual: false, receivedOnEarlierDay: false },
        "payment.take",
      ],
    ]);
  });

  it.each(rows)("%j needs %s", (of, permission) => {
    expect(refundPermission(of)).toBe(permission);
  });
});

describe("ownRepeatAdmitted", () => {
  const holding = (...permissions: string[]) =>
    authorityForRoles("person", [{ id: "custom", builtInKey: null, permissions }]);

  it.each([
    [["sale.refund"], "sale.refund", true],
    [["payment.take"], "sale.refund", true],
    [["payment.take"], "payment.take", true],
    [["sale.refund"], "payment.take", false],
    [["sale.rectify"], "sale.refund", false],
    [[], "payment.take", false],
  ] as const)(
    "holding %j, a repeat of a request needing %s is admitted: %s",
    (held, permission, admitted) => {
      expect(ownRepeatAdmitted(holding(...held), permission)).toBe(admitted);
    },
  );
});

describe("authorizeRefund", () => {
  const cashForCard: RefundOf = {
    payout: "cash",
    paidBy: "card",
    manual: false,
    receivedOnEarlierDay: false,
  };
  const attempts = () => ({ throttle: createPinThrottle(), slot: "station:device" });

  async function sessionOf(role: "staff" | "supervisor") {
    const deviceId = await seedSessionDevice(suite.db);
    const personId = await seedPerson(suite.db, role);
    return { personId, sessionId: await openSession(suite.db, deviceId, personId) };
  }

  it("authorizes a holder as themselves, with no PIN", async () => {
    const supervisor = await sessionOf("supervisor");
    const result = await withTransaction(suite.db, (tx) =>
      authorizeRefund(
        tx,
        { sessionId: supervisor.sessionId, attempts: attempts() },
        undefined,
        cashForCard,
      ),
    );
    expect(result).toEqual({
      authorizedBy: supervisor.personId,
      permission: "sale.refund",
      viaOverride: false,
    });
  });

  it("serves a refund to the card for a person who only takes payments, with no PIN", async () => {
    const staff = await sessionOf("staff");
    const result = await withTransaction(suite.db, (tx) =>
      authorizeRefund(tx, { sessionId: staff.sessionId, attempts: attempts() }, undefined, {
        ...cashForCard,
        payout: "card",
        receivedOnEarlierDay: true,
      }),
    );
    expect(result).toEqual({
      authorizedBy: staff.personId,
      permission: "payment.take",
      viaOverride: false,
    });
  });

  it("refuses a person without the cash permission and no override, naming it", async () => {
    const staff = await sessionOf("staff");
    const refused = await withTransaction(suite.db, (tx) =>
      authorizeRefund(
        tx,
        { sessionId: staff.sessionId, attempts: attempts() },
        undefined,
        cashForCard,
      ),
    ).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(AppError);
    expect(refused).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
  });

  it("authorizes a person without the cash permission on a holder's PIN, naming the holder", async () => {
    const staff = await sessionOf("staff");
    const supervisorId = await seedPerson(suite.db, "supervisor");
    const result = await withTransaction(suite.db, (tx) =>
      authorizeRefund(
        tx,
        { sessionId: staff.sessionId, attempts: attempts() },
        { personId: supervisorId, pin: "1234" },
        cashForCard,
      ),
    );
    expect(result).toEqual({
      authorizedBy: supervisorId,
      permission: "sale.refund",
      viaOverride: true,
    });
  });
});
