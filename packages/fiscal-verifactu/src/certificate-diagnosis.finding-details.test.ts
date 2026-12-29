import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { expect, it } from "vitest";
import {
  authority,
  material,
  NOW,
  parentFixture,
} from "../test/certificate-diagnosis-parent-fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { diagnoseCertificate } from "./certificate-diagnosis.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });

async function inspect(options: Parameters<typeof authority.issue>[0]) {
  const f = await parentFixture(suite.db);
  return diagnoseCertificate(
    f.deps,
    { ...f.request, source: "candidate", ...material(authority.issue(options)) },
    NOW,
  );
}

it.each([
  ["expired", "2026-10-16", { notAfter: new Date("2026-10-15T22:30:00Z") }],
  ["not_yet_valid", "2026-11-03", { notBefore: new Date("2026-11-02T23:30:00Z") }],
] as const)("answers an %s file with its date", async (localFinding, date, options) => {
  expect(await inspect(options)).toMatchObject({
    category: "local-finding",
    localFinding,
    details: { date },
  });
});

it("answers another company's file with no details", async () => {
  const answer = await inspect({ organizationIdentifier: "VATES-B87654321" });
  expect(answer).toMatchObject({ category: "local-finding", localFinding: "other_taxpayer" });
  expect(answer).not.toHaveProperty("details");
  expect(JSON.stringify(answer)).not.toMatch(/B87654321|89890001K/);
});

it("shows no evidence when the child's date is malformed", async () => {
  const f = await parentFixture(suite.db);
  const answer = await diagnoseCertificate(
    {
      ...f.deps,
      runChild: async (input, signal) => {
        const output = await f.deps.runChild(input, signal);
        if (output.outcome !== "completed") throw new Error("child did not complete");
        return {
          outcome: "completed",
          value: {
            ...(output.value as object),
            category: "local-finding",
            localFinding: "expired",
            details: { date: "PRIVATE" },
          },
        };
      },
    },
    f.request,
    NOW,
  );
  expect(answer).toMatchObject({ category: "unknown", localFinding: null });
  expect(JSON.stringify(answer)).not.toContain("PRIVATE");
});
