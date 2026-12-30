import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { fiscalRecordCount, inTx, send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import "./errors.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);
const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);

async function post(box: AdvanceVenue, billId: string, action: string, body: object) {
  const { app, cookie } = box.venue;
  const path = `/api/working-orders/${billId}/${action}`;
  on(box).ok(await send(app, cookie, "POST", path, { submissionId: randomUUID(), ...body }));
}

/** Staff press the button that closes the bill. */
const close = async (box: AdvanceVenue, billId: string) =>
  on(box).ok(await pressClose(box.venue, box.venue.cookie, billId));

/** The old box gives the whole payment back in Bookings. */
async function giveBackInBookings({ venue }: AdvanceVenue, advanceSaleId: string) {
  const { token } = await inTx(venue, (tx) =>
    startManagementSession(tx, { method: "password", personId: venue.adminId }),
  );
  const { credit } = bookingPaymentCredit(
    () => venue,
    () => token,
  );
  await credit([advanceSaleId], { outcome: "given_back" });
}

/** What this box does with the 5.00 of the payment that the 5.00 meal does not need. */
const THE_REST = {
  "kept as a tip": (now: AdvanceVenue, billId: string) =>
    post(now, billId, "overpaid/keep-as-tip", { overpaid: "5.00" }),
  refunded: async (now: AdvanceVenue, billId: string) => {
    const { onAdvance, settled, ok } = on(now);
    const { id } = (await onAdvance.balance(billId)).payments[0]!;
    ok(await settled.refund(billId, id, "5.00", { overpaid: true, outside: true }));
  },
};

it.each([
  ["kept as a tip", "after Close"],
  ["kept as a tip", "before Close"],
  ["refunded", "after Close"],
  ["refunded", "before Close"],
] as const)(
  "closes the bill and files its 5.00 once: 5.00 of the 10.00 booking payment %s here, all of it given back by the old box, whose records come back %s",
  async (rest, when) => {
    const old = await provisionOldBox(main.db);
    const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", {
      dishes: ["Small plate"],
      amount: "10.00",
      invoice: "ticket",
    });
    const now = await takeOverOnCopy(old);
    const { onAdvance, settled, reopen, billOf } = on(now);
    await answerNotPaid(now, billId);
    await post(now, billId, "booking-payments", { advanceSaleId });
    await THE_REST[rest](now, billId);
    if (when === "after Close") await close(now, billId);
    await giveBackInBookings(old, advanceSaleId);
    expect(await returnedTo(now, old)).not.toContain(false);
    if (when === "after Close") await reopen(billId);

    // The meal's 5.00, and the 5.00 of the payment that left twice.
    expect(await onAdvance.balance(billId)).toMatchObject({
      outstanding: "10.00",
      payments: [{ left: "-5.00" }],
    });
    await settled.pay(billId, "cash", "10.00");
    expect(billOf(billId).status).toBe("settled");
    expect(await onAdvance.balance(billId)).toMatchObject({ outstanding: "0.00" });
    const agency = standInAgency();
    await agency.file(now);
    expect(agency.holds(now)).toBe("5.00");

    const records = fiscalRecordCount(now.venue);
    await reopen(billId);
    await close(now, billId);
    expect(billOf(billId).status).toBe("settled");
    expect(fiscalRecordCount(now.venue)).toBe(records);
  },
);

it("closes the bill at 5.00 on a third box, where the first box's records come back", async () => {
  const old = await provisionOldBox(main.db);
  const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", {
    dishes: ["Small plate"],
    amount: "10.00",
    invoice: "ticket",
  });
  const maker = await takeOverOnCopy(old);
  await answerNotPaid(maker, billId);
  await post(maker, billId, "booking-payments", { advanceSaleId });
  await THE_REST["kept as a tip"](maker, billId);
  await close(maker, billId);
  const now = await takeOverOnCopy(maker, "T");
  await giveBackInBookings(old, advanceSaleId);
  expect(await returnedTo(now, old)).not.toContain(false);

  await on(now).reopen(billId);
  await on(now).settled.pay(billId, "cash", "10.00");
  expect(on(now).billOf(billId).status).toBe("settled");
  const agency = standInAgency();
  await agency.file(now);
  expect(agency.holds(now)).toBe("5.00");
});
