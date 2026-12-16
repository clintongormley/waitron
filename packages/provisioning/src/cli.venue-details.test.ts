import { expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { ALL_MODULES } from "@waitron/composition";
import {
  deploymentTableExists,
  readDeploymentEnvironment,
  stampDeployment,
  type VenueDatabase,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { runCli } from "./cli.js";
import { applyAllocatedTestVenue as applyVenue } from "../test/allocated-venue.js";
import { readTaxpayerIdentities } from "./taxpayer-guard.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const fields = {
  country: "ES",
  "tax-id": "B12345678",
  "legal-name": "Issuer SL",
  "taxpayer-domicile": "Calle Fiscal 8, 28013 Madrid",
  "venue-name": "Venue",
  territory: "ES-common",
  locale: "es-ES",
  "address-line1": "Calle Mayor 1",
  "address-line2": "Floor 2",
  "postal-code": "28001",
  city: "Madrid",
  province: "Madrid",
  "day-cutover": "06:00",
  "series-code": "A",
  "corrective-series-code": "R",
  "admin-name": "Owner",
  "admin-email": "owner@example.test",
};

async function run(changes: Partial<typeof fields> = {}) {
  const lines: string[] = [];
  let closed = false;
  const code = await runCli(
    [
      "venue",
      "--venue-dir",
      "/fixture/venue",
      "--yes",
      ...Object.entries({ ...fields, ...changes }).flatMap(([key, value]) => [`--${key}`, value]),
    ],
    {
      io: {
        stdout: (line) => void lines.push(line),
        stderr: (line) => void lines.push(line),
        prompt: async () => {
          throw new Error("Unexpected prompt");
        },
        promptSecret: async () => {
          throw new Error("Unexpected secret prompt");
        },
        clearScreen() {},
      },
      env: { WAITRON_ADMIN_PIN: "4321", WAITRON_ADMIN_PASSWORD: "dashPass123" },
      openVenue: async () =>
        ({
          venue: suite.db,
          node: suite.db,
          close: async () => {
            closed = true;
          },
        }) as unknown as VenueDatabase,
      applyVenue,
      modules: ALL_MODULES,
      readEnvironment: readDeploymentEnvironment,
      readDeploymentTable: deploymentTableExists,
      stampEnvironment: stampDeployment,
      readTaxpayers: readTaxpayerIdentities,
    },
  );
  expect(closed).toBe(true);
  return { code, lines };
}
function retained() {
  return Object.fromEntries(
    ["taxpayer", "settings", "nodes", "invoice_series", "verifactu_identities"].map((table) => [
      table,
      suite.db.all(sql`select * from ${sql.identifier(table)} order by rowid`),
    ]),
  );
}

it("saves the time zone of the province", async () => {
  expect((await run()).code).toBe(0);
  expect(
    suite.db.all(
      sql`select json_extract(doc, '$.timeZone') as zone from settings where module = 'business_day'`,
    ),
  ).toEqual([{ zone: "Europe/Madrid" }]);
});

it.each<[string, Partial<typeof fields>]>([
  ["venue-name", { "venue-name": "Another venue" }],
  ["address-line1", { "address-line1": "Calle Nueva 2" }],
  ["address-line2", { "address-line2": "Upper floor" }],
  ["postal-code", { "postal-code": "28014" }],
  ["city", { city: "Alcalá de Henares" }],
  ["province and its postcode", { province: "Sevilla", "postal-code": "41001" }],
  ["day-cutover", { "day-cutover": "04:30" }],
])(
  "the real CLI refuses a changed %s and preserves venue identity and series",
  async (_what, changes) => {
    expect((await run()).code).toBe(0);
    const before = retained();
    const refusal = await run(changes);
    expect(refusal.code).toBe(1);
    expect(refusal.lines.filter((line) => line.startsWith("provisioning."))).toEqual([
      "provisioning.second_venue {}",
    ]);
    expect(retained()).toEqual(before);
    expect((await run()).code).toBe(0);
    expect(retained()).toEqual(before);
  },
);
