import { unusedBookingRoom } from "@waitron/venue-service/testing/booking-room.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { createHash } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { CORE_CLASSIFICATION, CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  collectSuggestionItems,
  listTranslationGapCounts,
  resolveTranslationCells,
  saveContentTranslations,
  writeContentLanguages,
} from "@waitron/menu";
import { readImage, uploadImage } from "./images.js";
import { MEDIA_CONFIGURATION_TRANSFER, MEDIA_MODULE, MEDIA_TABLES } from "./module.js";
import { samplePreparedImage } from "./testing/sample-image.js";
import { unusedBookingAdvances } from "@waitron/module/src/testing/booking-advances.js";

/** This module's share of core's classification, which holds its tables. */
const MEDIA_CLASSIFICATION = CORE_CLASSIFICATION.filter(({ table }) =>
  (MEDIA_TABLES as readonly string[]).includes(table),
);

// Boot hands every descriptor seat to generic code (`apps/server/src/boot.ts`), so each case goes
// through the DESCRIPTOR rather than the function it names: a seat left empty or pointed at the
// wrong thing fails here and nowhere else.
const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});

it("exports picture bytes before their metadata", () => {
  expect(MEDIA_CLASSIFICATION).toEqual([
    expect.objectContaining({ table: "media_images", class: "state" }),
    expect.objectContaining({ table: "media_blobs", class: "state" }),
  ]);
  expect(MEDIA_CONFIGURATION_TRANSFER.tables).toEqual([
    { name: "media_blobs", before: ["media_images"] },
    {
      name: "media_images",
      before: ["products", "sections", "section_members", "menu_version_images"],
    },
  ]);
});

describe("the media module descriptor", () => {
  it("refuses a configuration bundle whose image bytes do not match their filename", () => {
    const transfer = MEDIA_MODULE.configurationTransfer;
    const validate = transfer?.kind === "tables" ? transfer.validate : undefined;
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 1]);
    const bundle = (filename: string) => ({
      media_images: [
        {
          id: "image-a",
          filename,
          original_hash: filename.slice(0, 64),
          source_hash: null,
          focus_x: 5000,
          focus_y: 5000,
          zoom: 100,
          revision: 1,
          original_filename: null,
          width: 8,
          height: 6,
          names: JSON.stringify({ en: "Bread" }),
        },
      ],
      media_blobs: [
        {
          hash: createHash("sha256").update(bytes).digest("hex"),
          format: "jpg",
          bytes: `\\x${bytes.toString("hex")}`,
        },
      ],
    });
    const context = {
      createdAt: new Date("2026-10-20T12:00:00Z"),
      country: "GB",
      area: null,
      timeZone: "Europe/London",
      dayCutover: "05:00",
      contentLanguages: { defaultLanguage: "en", languages: ["en"] },
      holidayArea: null,
    };
    const matching = `${createHash("sha256").update(bytes).digest("hex")}.jpg`;
    expect(() => validate?.(bundle(matching), context)).not.toThrow();
    expect(() => validate?.(bundle(`${"0".repeat(64)}.jpg`), context)).toThrow(
      expect.objectContaining({ code: "image.invalid_metadata" }),
    );
  });

  it("lets a manager into the image library and keeps staff and supervisors out", async () => {
    registerModulePermissions(MEDIA_MODULE.permissions!);
    await seedTaxpayer(suite.db);
    const app = new Hono();
    MEDIA_MODULE.routes!.mount(
      app,
      {
        db: suite.db,
        cfg: {},
        core: {
          bookingAdvances: unusedBookingAdvances(),
          floorPlanSets: {
            copyLayouts: () => Promise.reject(new Error("unused floor plan sets")),
            readLayouts: () => Promise.reject(new Error("unused floor plan sets")),
            zonesShowing: () => Promise.reject(new Error("unused floor plan sets")),
          },
          floorDeletion: {
            removeSets: async () => {},
            readImpact: async () => {
              throw new Error("unused floor deletion");
            },
            clear: async () => {
              throw new Error("unused floor deletion");
            },
          },
          bookingRoom: unusedBookingRoom(),
          bookingTableOffLayout: async () => undefined,
          seatTable: async () => {
            throw new Error("unused");
          },
        },
      },
      () => {},
    );
    const statusFor = async (role: "staff" | "supervisor" | "manager") => {
      const [person] = await seedPersons(suite.db, {
        displayName: role,
        pinHash: hashPin("1234"),
        role,
      });
      const session = await suite.db.transaction((tx) =>
        startManagementSession(tx, { method: "password", personId: person!.id }),
      );
      const response = await app.request("/management-api/images", {
        headers: { Cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
      });
      return response.status;
    };
    expect(await statusFor("staff")).toBe(403);
    expect(await statusFor("supervisor")).toBe(403);
    expect(await statusFor("manager")).toBe(200);
  });

  it("reports a photo with no name in a candidate default language as a translation gap", async () => {
    await withTransaction(suite.db, async (tx) => {
      await uploadImage(
        tx,
        {
          image: await samplePreparedImage({ width: 8 }),
          names: { en: "Bread" },
        },
        { fallbackLanguage: "en" },
      );
      const counts = await listTranslationGapCounts(
        tx,
        { defaultLanguage: "fr", languages: ["fr", "en"] },
        ["image"],
        [MEDIA_MODULE.contentTranslations!],
      );
      expect(counts).toEqual([
        { language: "fr", count: 1 },
        { language: "en", count: 0 },
      ]);
    });
  });

  describe("photo translations", () => {
    const context = {
      fallbackLanguage: "en",
      required: [],
      contributions: [MEDIA_MODULE.contentTranslations!],
    };

    it("saves a translated name alongside the photo's original name", async () => {
      await seedVenueSettings(suite.db);
      const image = await withTransaction(suite.db, async (tx) => {
        await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "fr"] });
        const { image } = await uploadImage(tx, {
          image: await samplePreparedImage({ width: 8 }),
          names: { en: "Bread" },
        });
        const ref = { kind: "image", id: image.id, language: "fr", field: "name" } as const;
        const { cells } = await resolveTranslationCells(tx, [ref], context);
        await saveContentTranslations(
          tx,
          { edits: [{ ...ref, expected: cells[0]!.expected, text: "Pain" }] },
          context,
        );
        return image;
      });

      const saved = await readImage(suite.db, image.id);
      expect(saved.names).toEqual({ en: "Bread", fr: "Pain" });
      expect(saved.revision).toBe(image.revision + 1);
    });

    it("prefers the default photo name for suggestions and falls back to an enabled name", async () => {
      await seedVenueSettings(suite.db);
      await withTransaction(suite.db, async (tx) => {
        await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "fr"] });
        const { image } = await uploadImage(tx, {
          image: await samplePreparedImage({ width: 8 }),
          originalFilename: "bread.png",
          names: { en: "Bread", fr: "Pain" },
        });
        await uploadImage(tx, {
          image: await samplePreparedImage({ width: 9 }),
          originalFilename: "cake.png",
          names: { en: "Cake" },
        });
        await writeContentLanguages(tx, { defaultLanguage: "de", languages: ["fr", "de", "es"] });
        const { image: soup } = await uploadImage(tx, {
          image: await samplePreparedImage({ width: 10 }),
          names: { de: "Suppe", fr: "Potage" },
        });

        const items = await collectSuggestionItems(tx, context, new Set());
        const photos = items
          .filter(({ kind }) => kind === "image")
          .map(({ ref, staffName, existing, missing }) => ({ ref, staffName, existing, missing }));
        expect(photos).toHaveLength(2);
        expect(photos).toEqual(
          expect.arrayContaining([
            {
              ref: `image:${image.id}`,
              staffName: "Pain",
              existing: { fr: "Pain" },
              missing: ["de", "es"],
            },
            {
              ref: `image:${soup.id}`,
              staffName: "Suppe",
              existing: { de: "Suppe", fr: "Potage" },
              missing: ["es"],
            },
          ]),
        );
      });
    });
  });
});
