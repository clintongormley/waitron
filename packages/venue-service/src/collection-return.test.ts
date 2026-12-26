import { randomUUID } from "node:crypto";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { expect, it } from "vitest";
import { VENUE_SERVICE_HANDOVER } from "./collection-return.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("refuses a batch with one invalid cancellation and stops collection of both orders in a valid batch", async () => {
  const first = {
    orderId: randomUUID(),
    saleId: randomUUID(),
    cancelledAt: "2026-12-23T12:00:00.000Z",
  };
  const second = {
    orderId: randomUUID(),
    saleId: randomUUID(),
    cancelledAt: "2026-12-23T12:01:00.000Z",
  };
  const stopped: { orderId: string; saleId: string; cancelledAt: string }[] = [];
  const receive = (last: typeof first) =>
    withTransaction(suite.db, (tx) =>
      VENUE_SERVICE_HANDOVER.returnRecords!.receive(tx, "spare", [first, last], new Date(), {
        own: {
          stopCollection: async (row) => {
            stopped.push(row);
          },
        },
      }),
    );

  await expect(receive({ ...second, cancelledAt: "invalid" })).rejects.toMatchObject({
    code: "handover.return_refused",
  });

  const mismatch = { ...second, refunds: [{ nodeId: "another box" }] };
  await expect(receive(mismatch)).resolves.toBe(true);
  expect(stopped.splice(0)).toEqual([first, mismatch]);
  await expect(receive(second)).resolves.toBe(true);
  expect(stopped).toEqual([first, second]);
});
