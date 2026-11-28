import { Hono } from "hono";
import { beforeEach, expect, it } from "vitest";
import { readVenueSettings, saveVenueFields, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { venueFiscalSelection } from "@waitron/provisioning";
import { ALL_MODULES } from "./modules.js";
import { readKitchenLanguage } from "./kitchen-language.js";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";
import { readVenueContentLanguagePolicy } from "./venue-locale.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const path = "/management-api/venue-languages";
const spanish = { defaultLanguage: "es", languages: ["es", "en"] };
const english = { defaultLanguage: "en", languages: ["en", "es", "gl"] };
let venue: Venue;
let app: Hono;

beforeEach(async () => {
  venue = await setupVenue(suite.db);
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(tx, { defaultContentLanguage: "es", contentLanguages: ["es", "en"] }, null),
  );
  await mount();
});

async function mount() {
  const policy = await readVenueContentLanguagePolicy(suite.db);
  app = new Hono();
  mountVenueSettingsApi(
    app,
    {
      db: suite.db,
      fiscal: venueFiscalSelection(ALL_MODULES, "ES-common").contribution!,
      venueLocale: "es-ES",
      ...policy,
    },
    () => {},
  );
}

function read(cookie = venue.managerCookie) {
  return app.request(path, { headers: { cookie } });
}

function write(body: unknown, cookie = venue.managerCookie) {
  return app.request(path, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const change = { content: { expected: spanish, value: english } };
const stored = () => withTransaction(suite.db, readVenueSettings);

it("reads area wording and saves the main and offered languages in one revision", async () => {
  const before = await stored();
  const initial = await read();
  expect(initial.status).toBe(200);
  expect(await initial.json()).toMatchObject({
    content: spanish,
    contentRules: { required: ["es"], official: ["es", "ca", "ca-ES-valencia", "gl", "eu"] },
    requiredNote: { area: { en: "Spain" } },
    kitchenLanguages: ["en", "es"],
  });

  const saved = await write(change);
  expect(saved.status).toBe(200);
  expect((await saved.json()).content).toEqual(english);
  const after = await stored();
  expect(after.revision).toBe(before.revision + 1);
  expect(after.doc.defaultContentLanguage).toBe("en");
  expect(after.doc.contentLanguages).toEqual(["en", "es", "gl"]);
  expect(after.doc.invoiceLocales).toEqual(["es-ES"]);
});

it("refuses a stale draft without overwriting the language choices saved elsewhere", async () => {
  expect((await write(change)).status).toBe(200);
  const before = await stored();
  const stale = await write({ content: { expected: spanish, value: spanish } });
  expect(stale.status).toBe(409);
  expect((await stale.json()).error.code).toBe("venue.detail_changed");
  expect(await stored()).toEqual(before);
});

it("reports the kitchen wording before and after the first saved content languages", async () => {
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(tx, { defaultContentLanguage: null, contentLanguages: null }, null),
  );
  const opened = await read();
  expect(opened.status).toBe(200);
  expect(await opened.json()).toMatchObject({
    content: { defaultLanguage: "es", languages: ["es"] },
    kitchenLanguage: "en",
  });
  expect(await withTransaction(suite.db, readKitchenLanguage)).toBe("en-GB");
  const saved = await write({
    content: { expected: { defaultLanguage: "es", languages: ["es"] }, value: spanish },
  });
  expect(saved.status).toBe(200);
  expect((await saved.json()).kitchenLanguage).toBe("es");
  expect(await withTransaction(suite.db, readKitchenLanguage)).toBe("es-ES");
});

it("answers the explanation and enforces the required languages from the same area", async () => {
  const catalan = { defaultLanguage: "es", languages: ["es", "ca", "en"] };
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(tx, { province: "Barcelona", contentLanguages: catalan.languages }, null),
  );
  const originalArea = await read();
  expect(originalArea.status).toBe(200);
  expect(await originalArea.json()).toMatchObject({
    contentRules: { required: ["es"] },
    requiredNote: { area: { en: "Spain" } },
  });

  await mount();
  const currentArea = await read();
  expect(currentArea.status).toBe(200);
  expect(await currentArea.json()).toMatchObject({
    contentRules: { required: ["ca", "es"] },
    requiredNote: { area: { en: "Catalonia" } },
  });
  const before = await stored();
  const refused = await write({ content: { expected: catalan, value: spanish } });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({
    error: { code: "content.language_required", params: { language: "ca" } },
  });
  expect(await stored()).toEqual(before);
});

it("preserves the invalid-list refusal and saves no settings", async () => {
  const before = await stored();
  const value = { defaultLanguage: "es", languages: ["es", "en-GB"] };
  const refused = await write({ content: { expected: spanish, value } });
  expect(refused.status).toBe(400);
  expect((await refused.json()).error.code).toBe("content.languages_invalid");
  expect(await stored()).toEqual(before);
});

it("requires venue.view to read and venue.configure to write", async () => {
  const before = await stored();
  const reading = await read(venue.staffCookie);
  expect(reading.status).toBe(403);
  expect((await reading.json()).error).toMatchObject({
    code: "authorization.not_permitted",
    params: { permission: "venue.view" },
  });
  const writing = await write(change, venue.staffCookie);
  expect(writing.status).toBe(403);
  expect((await writing.json()).error).toMatchObject({
    code: "authorization.not_permitted",
    params: { permission: "venue.configure" },
  });
  expect(await stored()).toEqual(before);
});
