import { expect, it } from "vitest";
import { CORE_MIGRATIONS, incidents, withTransaction } from "@waitron/db";
import { seedCashSale, seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { raiseDishesNotSent } from "./dish-not-sent-alert.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("records the customer's missing kitchen send against the sale without a till", async () => {
  const db = suite.db;
  await seedVenue(db);
  const origin = { source: "customer", deviceId: null } as const;
  const { saleId, nodeId } = await seedCashSale(db);
  const order = await seedWorkingOrder(db, { ...origin, nodeId });
  await withTransaction(db, (tx) =>
    raiseDishesNotSent(
      tx,
      { origin },
      saleId,
      order.id,
      { dishes: [{ productId: "dish", name: "Dish", variantName: null }] },
      new Date(),
      undefined,
    ),
  );
  expect(await db.select().from(incidents)).toMatchObject([
    { ...origin, saleId, code: "route.dish_not_sent" },
  ]);
});
