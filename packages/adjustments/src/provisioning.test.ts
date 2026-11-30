import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { StarterContentLanguage, StarterTranslations } from "@waitron/country-packs";
import { settings, CORE_MIGRATIONS, taxpayer, withTransaction } from "@waitron/db";
import type { Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import { createAdjustmentReason, listAdjustmentReasons } from "./operations.js";
import { ADJUSTMENTS_PROVISIONING } from "./provisioning.js";
import { STARTER_REASON_NAMES } from "./starter-content.js";

const expected: StarterTranslations<StarterContentLanguage> = STARTER_REASON_NAMES;

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
let db: Database;
beforeAll(() => {
  db = suite.db;
});

async function provisionedNode({
  country,
  province,
  invoiceLocales,
}: {
  country: string;
  province: string | null;
  invoiceLocales: string[];
}) {
  await seedTaxpayer(db);
  await db.update(taxpayer).set({ country }).where(eq(taxpayer.id, 1));
  await seedVenue(db, {
    name: "Venue",
    province,
    invoiceLocales,
  });
  return { nodeId: await seedNode(db) };
}

function reasons() {
  return withTransaction(db, (tx) => listAdjustmentReasons(tx));
}

describe("ADJUSTMENTS_PROVISIONING", () => {
  it.each(["en", "es"] as const)(
    "uses the chosen %s reason names without changing customer maps",
    async (staffLanguage) => {
      const node = await provisionedNode({
        country: "ES",
        province: "Madrid",
        invoiceLocales: [staffLanguage === "en" ? "es-ES" : "en-GB"],
      });
      await withTransaction(db, (tx) =>
        ADJUSTMENTS_PROVISIONING.seed!.run(tx, node, undefined, { staffLanguage }),
      );
      expect((await reasons()).map(({ name, names }) => ({ name, names }))).toEqual(
        Object.keys(STARTER_REASON_NAMES).map((english) => ({
          name: staffLanguage === "en" ? english : expected[english]!.es,
          names: { en: english, es: expected[english]!.es },
        })),
      );
    },
  );

  it("gives a new venue the nine starter reasons, in order, named in the staff language with a name in each content language", async () => {
    const node = await provisionedNode({
      country: "ES",
      province: null,
      invoiceLocales: ["es-ES", "en-GB"],
    });

    const report = await db.transaction((tx) => ADJUSTMENTS_PROVISIONING.seed!.run(tx, node));

    expect(report).toBe("starter void and comp reasons ready");
    const seeded = await reasons();
    expect(
      seeded.map((reason) => [
        reason.kind,
        reason.names.en,
        reason.maxAmount,
        reason.maxPercentBp,
        reason.noteRequired,
      ]),
    ).toEqual([
      ["void", "Entry error", null, null, false],
      ["void", "Item not available", null, null, false],
      ["void", "Customer changed mind", null, null, false],
      ["void", "Not served", null, null, false],
      ["void", "Other", null, null, true],
      ["comp", "Complaint", "0.00", null, false],
      ["comp", "On the house", "0.00", null, false],
      ["comp", "Staff meal", null, 5000, false],
      ["comp", "General discount", "0.00", null, false],
    ]);
    expect(seeded.map((reason) => reason.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(seeded.map((reason) => [reason.name, reason.names])).toEqual(
      [
        "Entry error",
        "Item not available",
        "Customer changed mind",
        "Not served",
        "Other",
        "Complaint",
        "On the house",
        "Staff meal",
        "General discount",
      ].map((english) => {
        const spanish = english === "General discount" ? "Descuento general" : expected[english].es;
        return [spanish, { en: english, es: spanish }];
      }),
    );
    const all = ["comp", "discount_percent", "discount_amount"];
    expect(seeded.map((reason) => reason.actions)).toEqual([
      ["cancel"],
      ["cancel"],
      ["cancel"],
      ["cancel"],
      ["cancel"],
      all,
      all,
      ["discount_percent", "discount_amount"],
      all,
    ]);
    expect(seeded.map((reason) => reason.maxAmount)).toEqual([
      null,
      null,
      null,
      null,
      null,
      "0.00",
      "0.00",
      null,
      "0.00",
    ]);
    expect(
      (await db.select().from(settings)).filter((row) => row.module === "adjustments"),
    ).toEqual([]);
  });

  it("gives it an English plain name, with a name in each content language, where the venue's first invoice language is English", async () => {
    const node = await provisionedNode({
      country: "ES",
      province: null,
      invoiceLocales: ["en-GB", "es-ES"],
    });

    await db.transaction((tx) => ADJUSTMENTS_PROVISIONING.seed!.run(tx, node));

    const seeded = await reasons();
    expect(seeded.map((reason) => reason.names)).toEqual(
      seeded.map((reason) => ({ en: reason.name, es: expected[reason.name].es })),
    );
    expect(seeded.map((reason) => reason.name)).toEqual([
      "Entry error",
      "Item not available",
      "Customer changed mind",
      "Not served",
      "Other",
      "Complaint",
      "On the house",
      "Staff meal",
      "General discount",
    ]);
  });

  it.each([
    [
      "ES",
      "Valencia",
      "es-ES",
      ["ca-ES-valencia", "es"],
      "es",
      { "ca-ES-valencia": "Descompte general", es: "Descuento general" },
    ],
    [
      "ES",
      "Barcelona",
      "ca-ES",
      ["ca", "es"],
      "es",
      { ca: "Descompte general", es: "Descuento general" },
    ],
    [
      "ES",
      "Pontevedra",
      "en-GB",
      ["gl", "es"],
      "en",
      { gl: "Desconto xeral", es: "Descuento general" },
    ],
    ["ES", "Madrid", "en-GB", ["es"], "en", { es: "Descuento general" }],
    ["GB", "London", "en-GB", [], "en", {}],
  ] as const)(
    "names the reasons of a venue in %s, %s, with %s receipts, in its content and staff languages",
    async (country, province, receipt, languages, staffLanguage, discountNames) => {
      const node = await provisionedNode({ country, province, invoiceLocales: [receipt] });

      await db.transaction((tx) => ADJUSTMENTS_PROVISIONING.seed!.run(tx, node));

      const seeded = await reasons();
      expect(seeded.at(-1)?.names).toEqual({ en: "General discount", ...discountNames });
      expect(seeded.map((reason) => reason.names.en)).toEqual(Object.keys(STARTER_REASON_NAMES));
      expect(seeded.map((reason) => reason.names)).toEqual(
        seeded.map((reason) => {
          const english = reason.names.en;
          const names: Record<string, string> = { en: english };
          for (const language of languages) names[language] = expected[english][language];
          return names;
        }),
      );
      expect(seeded.map((reason) => reason.name)).toEqual(
        seeded.map((reason) =>
          staffLanguage === "en" ? reason.names.en : expected[reason.names.en].es,
        ),
      );
    },
  );

  it("names every starter in the file, and nothing else", async () => {
    const node = await provisionedNode({
      country: "ES",
      province: "Valencia",
      invoiceLocales: ["es-ES"],
    });

    await db.transaction((tx) => ADJUSTMENTS_PROVISIONING.seed!.run(tx, node));

    expect((await reasons()).map((reason) => reason.names.en)).toEqual(
      Object.keys(STARTER_REASON_NAMES),
    );
  });

  it("adds nothing on a second run", async () => {
    const node = await provisionedNode({
      country: "ES",
      province: null,
      invoiceLocales: ["es-ES"],
    });
    await db.transaction((tx) => ADJUSTMENTS_PROVISIONING.seed!.run(tx, node));

    await expect(
      db.transaction((tx) => ADJUSTMENTS_PROVISIONING.seed!.run(tx, node)),
    ).resolves.toBe("reasons already present");

    expect(await reasons()).toHaveLength(9);
  });

  it("adds nothing to a venue that already has a reason", async () => {
    const node = await provisionedNode({
      country: "ES",
      province: null,
      invoiceLocales: ["es-ES"],
    });
    await withTransaction(db, async (tx) => {
      await createAdjustmentReason(tx, {
        name: "Complaint",
        names: {},
        kind: "comp",
        actions: ["comp"],
        maxPercentBp: null,
        maxAmount: null,
        noteRequired: true,
      });
    });

    await db.transaction((tx) => ADJUSTMENTS_PROVISIONING.seed!.run(tx, node));

    expect((await reasons()).map((reason) => reason.name)).toEqual(["Complaint"]);
  });
});
