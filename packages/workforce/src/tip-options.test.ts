import { CORE_MIGRATIONS, departments, withTransaction } from "@waitron/db";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { expect, it } from "vitest";
import { insertTimeEntry, seedFixtureVenue } from "../test/fixtures.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { tipOptions } from "./tip-options.js";

const venue = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });

it("offers active people and departments by name once anyone has clocked in, even a leaver", async () => {
  const { db } = venue;
  await seedTaxpayer(db);
  await seedFixtureVenue(db);
  const nodeId = await seedNode(db);
  const [sam, alex, former] = await seedPersons(db, [
    { displayName: "Sam" },
    { displayName: "Alex" },
    { displayName: "Former", status: "suspended" },
    { displayName: "Invited", status: "pending" },
  ]);
  const [restaurant, deli] = await db
    .insert(departments)
    .values([
      { name: "Restaurant", tradingName: "Main" },
      { name: "Deli", tradingName: "Main" },
      { name: "Bar", tradingName: "Main", active: false },
    ])
    .returning();
  expect(await withTransaction(db, tipOptions)).toBeNull();
  await insertTimeEntry(db, { nodeId, personId: former!.id, entryKind: "in" });
  expect(await withTransaction(db, tipOptions)).toEqual({
    people: [
      { id: alex!.id, displayName: "Alex" },
      { id: sam!.id, displayName: "Sam" },
    ],
    departments: [
      { id: deli!.id, name: "Deli" },
      { id: restaurant!.id, name: "Restaurant" },
    ],
  });
});
