import { expect, it } from "vitest";
import { COLLECTION_SETTINGS } from "./collection-settings.js";
import { GUEST_MAIL_SETTINGS, guestMessage } from "./guest-mail-settings.js";
import { TABLE_APPROVAL_SETTINGS } from "./table-approval-settings.js";

const mail = {
  ready: { en: "{venue}: order {number} is ready" },
  receipt: { en: "Order {number}, {amount}, from {venue}" },
};

it("keeps each language's guest emails trimmed and drops the ones left blank", () => {
  expect(
    GUEST_MAIL_SETTINGS.parse({
      ready: { en: "  Order {number} is ready ", ca: "   " },
      receipt: {},
    }),
  ).toEqual({ ok: true, doc: { ready: { en: "Order {number} is ready" }, receipt: {} } });
  expect(GUEST_MAIL_SETTINGS.defaults()).toEqual({ ready: {}, receipt: {} });
});

it.each([
  ["nothing at all", null, "ready"],
  ["a list for the ready email", { ...mail, ready: [] }, "ready"],
  ["a text that is not text", { ...mail, ready: { en: 5 } }, "ready"],
  ["a link", { ...mail, ready: { en: "See www.example.com" } }, "ready"],
  ["an unknown language", { ...mail, ready: { "not a language": "Ready" } }, "ready"],
  ["the amount in the ready email", { ...mail, ready: { en: "{amount} ready" } }, "ready"],
  ["a detail used twice", { ...mail, receipt: { en: "{number} {number}" } }, "receipt"],
  ["no receipt email", { ready: mail.ready }, "receipt"],
])("refuses guest emails with %s, naming the email", (_, value, field) => {
  expect(GUEST_MAIL_SETTINGS.parse(value)).toEqual({ ok: false, field });
});

it("fills a guest email's details in the guest's language, and writes none in another", () => {
  const details = { venue: "Garden", number: "12", amount: "€8.50" };
  expect(guestMessage(mail.receipt, "en", details)).toBe("Order 12, €8.50, from Garden");
  expect(guestMessage(mail.receipt, "fr", details)).toBeUndefined();
});

it.each([
  [null, "doc"],
  [{ dishes: 0, cents: 100 }, "dishes"],
  [{ dishes: "5", cents: 100 }, "dishes"],
  [{ dishes: 5, cents: 0 }, "cents"],
  [{ dishes: 5, cents: 10.5 }, "cents"],
  [{ dishes: 5 }, "cents"],
  [{ dishes: 5, cents: 100, minutes: 3 }, "minutes"],
])("refuses table order limits %j, naming the field", (value, field) => {
  expect(TABLE_APPROVAL_SETTINGS.parse(value)).toEqual({ ok: false, field });
});

it("accepts one dish and one cent, and starts at 40 dishes and 400.00", () => {
  const least = { dishes: 1, cents: 1 };
  expect(TABLE_APPROVAL_SETTINGS.parse(least)).toEqual({ ok: true, doc: least });
  expect(TABLE_APPROVAL_SETTINGS.defaults()).toEqual({ dishes: 40, cents: 40000 });
});

const department = "01234567-0123-4567-8123-0123456789ab";
const pickup = {
  enabled: true,
  zoneId: "counter",
  preparationMinutes: 1440,
  intervalMinutes: 1440,
  limit: 2000,
};
it.each([
  ["doc", null],
  ["enabled", { ...pickup, enabled: "yes" }],
  ["zoneId", { ...pickup, zoneId: null }],
  ["zoneId", { ...pickup, enabled: false, zoneId: "" }],
  ["preparationMinutes", { ...pickup, preparationMinutes: 0 }],
  ["intervalMinutes", { ...pickup, intervalMinutes: 1441 }],
  ["limit", { ...pickup, limit: 1.5 }],
  ["colour", { ...pickup, colour: "red" }],
])("refuses collection settings with a wrong %s", (field, value) => {
  expect(COLLECTION_SETTINGS.parse({ [department]: value })).toEqual({ ok: false, field });
});

it("turns collection off when an import brings its settings without their counter", () => {
  const saved = { [department]: pickup };
  expect(COLLECTION_SETTINGS.parse(saved)).toEqual({ ok: true, doc: saved });
  const clear = (doc: Parameters<NonNullable<typeof COLLECTION_SETTINGS.clearMissing>>[0]) =>
    COLLECTION_SETTINGS.clearMissing!(
      doc,
      (table, id) =>
        (table === "departments" && id === department) || table + id === "floor_zonescounter",
    );
  expect(clear({ ...saved, ["11234567-0123-4567-8123-0123456789ab"]: pickup })).toEqual(saved);
  const missing = { ...pickup, zoneId: "terrace" };
  expect(clear({ [department]: missing })).toEqual({
    [department]: { ...pickup, enabled: false, zoneId: null },
  });
  const defaults = COLLECTION_SETTINGS.defaults();
  expect(clear(defaults)).toEqual(defaults);
});
