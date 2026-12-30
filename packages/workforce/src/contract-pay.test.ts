import { CHECK_VIOLATION, CORE_MIGRATIONS, captureError, isRefusal } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { expect, it } from "vitest";
import { seedEmployment, seedPerson } from "../test/fixtures.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { employmentTerms } from "./schema/index.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });

async function contract() {
  const employmentId = await seedEmployment(suite.db, { personId: await seedPerson(suite.db) });
  return { employmentId, fullTime: true, minutesPerWeek: 2400 };
}

const hourly = { payUnit: "hour", payAmount: 1200 } as const;

it("keeps an explicit zero contribution distinct from using the venue rate", async () => {
  const terms = await contract();
  await suite.db.insert(employmentTerms).values([
    { ...terms, ...hourly, startsOn: "2026-01-01", socialSecurityRate: 0 },
    { ...terms, ...hourly, startsOn: "2026-02-01" },
  ]);
  expect(
    await suite.db.select().from(employmentTerms).orderBy(employmentTerms.startsOn),
  ).toMatchObject([
    { ...hourly, socialSecurityRate: 0, payToCheck: false },
    { ...hourly, socialSecurityRate: null, payToCheck: false },
  ]);
});

it("refuses incomplete pay, invalid amounts, payment counts and contribution rates", async () => {
  const terms = await contract();
  const monthly = { payUnit: "month", payAmount: 150000 } as const;
  for (const pay of [
    { ...hourly, payUnit: "week" as "hour" },
    { payUnit: "year" },
    { payAmount: 1200 },
    { ...hourly, payAmount: 0 },
    monthly,
    { ...monthly, paymentsPerYear: 12.5 },
    { ...hourly, payAmount: 1.5 },
    { ...hourly, extraHourPay: -1 },
    { ...hourly, extraHourPay: 1.5 },
    { ...hourly, socialSecurityRate: 1.5 },
    { ...monthly, paymentsPerYear: 11 },
    { ...monthly, paymentsPerYear: 17 },
    { ...hourly, paymentsPerYear: 12 },
    { paymentsPerYear: 14 },
    { extraHourPay: 1500 },
    { socialSecurityRate: 0 },
    { ...hourly, socialSecurityRate: -1 },
    { ...hourly, socialSecurityRate: 10001 },
  ] as const) {
    const error = await captureError(() =>
      suite.db.insert(employmentTerms).values({ ...terms, startsOn: "2026-01-01", ...pay }),
    );
    expect(isRefusal(error, CHECK_VIOLATION), JSON.stringify(pay)).toBe(true);
  }
});
