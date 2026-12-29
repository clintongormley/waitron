import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { CORE_MIGRATIONS } from "../migrations.js";
import { useVenueDb } from "../testing/venue-db.js";
import { isTipUsed, tipUsedPrint, tipUsedSql } from "./bill-payments.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("tells a tip used for a bill from every other fingerprint, in code and in the database", () => {
  const used = tipUsedPrint();
  expect(tipUsedPrint()).not.toBe(used);
  const prints = [used, "a".repeat(64), "found:46", `x${used}`, used.toUpperCase()];
  const inDatabase = prints.map(
    (print) =>
      suite.db.get<{ used: number }>(
        sql`select ${tipUsedSql(sql`row`)} as used from (select ${print} as fingerprint) as row`,
      )!.used,
  );
  expect(inDatabase).toEqual([1, 0, 0, 0, 0]);
  expect(prints.map((fingerprint) => Number(isTipUsed({ fingerprint })))).toEqual(inDatabase);
});
