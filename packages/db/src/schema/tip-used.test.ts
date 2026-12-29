import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { CORE_MIGRATIONS } from "../migrations.js";
import { useVenueDb } from "../testing/venue-db.js";
import { tipUsedOf, tipUsedPrint, tipUsedSql } from "./bill-payments.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("tells a tip used for a bill from every other fingerprint, in code and in the database", () => {
  const requestId = "0b5c1c39-5f0e-4f0f-9d0a-0f6f2f7d1a11";
  const used = tipUsedPrint(requestId, 200);
  const others = ["a".repeat(64), "found:46", `x${used}`];
  expect(tipUsedOf(used)).toEqual({ requestId, cents: 200 });
  expect(others.map(tipUsedOf)).toEqual([undefined, undefined, undefined]);
  const inDatabase = [used, ...others].map(
    (print) =>
      suite.db.get<{ used: number }>(
        sql`select ${tipUsedSql(sql`row`)} as used from (select ${print} as fingerprint) as row`,
      )!.used,
  );
  expect(inDatabase).toEqual([1, 0, 0, 0]);
});
