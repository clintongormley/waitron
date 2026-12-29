import { eq } from "drizzle-orm";
import { bookingAdvances, bookings } from "@waitron/bookings";
import {
  captureError,
  TRANSITION_REFUSAL,
  triggerRaised,
  billAdvances,
  sales,
  workingOrders,
} from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { expect, it, vi } from "vitest";
import { receiptLabelsFor } from "@waitron/country-packs";
import { receiptDayNumeric } from "./receipt-dates.js";
import { readBillTicket } from "./receipt-version.js";
import {
  inTx,
  capturedPendingPayment,
  fiscalRecordCount,
  tendersOfBill,
} from "./testing/bill-venue.js";
import { provisionBookingVenue, venueToday } from "./testing/booked-party.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const { startServer, httpPort } = ephemeralServerFixture();

it("recovers a captured booking charge once across two full starts", async () => {
  const db = suite.db;
  const { venue } = await provisionBookingVenue(db);
  const [booking] = await db
    .insert(bookings)
    .values({
      bookingDate: venueToday(),
      bookingTime: "21:00",
      partySize: 2,
      contactName: "Guest",
      createdBy: venue.adminId,
    })
    .returning();
  const nodeId = venue.cfg.nodeId;
  const order = await seedWorkingOrder(db, {
    source: "device",
    deviceId: venue.deviceId,
    nodeId,
    advanceBookingId: booking!.id,
    advanceBookingDate: booking!.bookingDate,
    advancePartySize: 2,
  });
  const billPaymentId = await capturedPendingPayment(venue, order.id, 1000, {
    deviceId: venue.deviceId,
  });
  expect(await db.select().from(sales)).toEqual([]);
  for (let start = 0; start < 2; start++) {
    await withTradingBootServer(
      {
        db,
        nodeId,
        httpPort,
        scratchPrefix: "waitron-booking-card-",
        start: async (env) => {
          const server = await startServer(env, env, { boxHost: synchronisedBoxHost() });
          try {
            await vi.waitFor(
              () =>
                expect(server.health.readJobs?.()["card.follow_up"]?.lastRunAt).toEqual(
                  expect.any(String),
                ),
              { timeout: 10000 },
            );
            return server;
          } catch (error) {
            await server.close();
            throw error;
          }
        },
      },
      async () => {
        const links = await db.select().from(bookingAdvances);
        expect(links).toMatchObject([{ bookingId: booking!.id }]);
        const saleId = links[0]!.advanceSaleId;
        expect(await db.select().from(sales)).toMatchObject([
          { id: saleId, total: 1000, workingOrderId: order.id },
        ]);
        expect(fiscalRecordCount(venue)).toBe(1);
        expect(await db.select().from(payments)).toMatchObject([
          { saleId, billPaymentId, state: "captured" },
        ]);
        expect(await tendersOfBill(venue, order.id)).toMatchObject([
          { method: "card", amount: 1000, billPaymentId },
        ]);
        expect(await db.select().from(workingOrders)).toMatchObject([{ status: "settled" }]);
        expect(await db.select().from(billAdvances)).toEqual([]);
        const ticket = await inTx(venue, (tx) =>
          readBillTicket(venue.backend, tx, venue.cfg, order.id),
        );
        const description = receiptLabelsFor("es-ES")
          .paymentOnAccountForBooking.replace(
            "{date}",
            receiptDayNumeric(booking!.bookingDate, "es-ES"),
          )
          .replace("{guests}", "2");
        expect(ticket.lines).toMatchObject([
          { gross: "10.00", descriptions: { "es-ES": description } },
        ]);
      },
    );
  }
}, 60000);

it("freezes the booking and its original details even while the bill is open", async () => {
  const db = suite.db;
  const order = await seedWorkingOrder(db, {
    advanceBookingId: crypto.randomUUID(),
    advanceBookingDate: venueToday(),
    advancePartySize: 2,
  });

  for (const change of [
    { advanceBookingId: null },
    { advanceBookingDate: null },
    { advancePartySize: 3 },
    { advanceTableId: crypto.randomUUID() },
  ]) {
    const refusal = await captureError(async () =>
      db.update(workingOrders).set(change).where(eq(workingOrders.id, order.id)),
    );
    expect(triggerRaised(refusal, TRANSITION_REFUSAL)).toBe(true);
  }
});
