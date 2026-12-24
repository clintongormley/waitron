import { defineSettingsDocument } from "@waitron/db";
import { isRecord } from "./request-keys.js";

export const TABLE_APPROVAL_SETTINGS = defineSettingsDocument<{ dishes: number; cents: number }>({
  module: "table_approval",
  version: 1,
  transfers: false,
  defaults: () => ({ dishes: 40, cents: 40000 }),
  parse(value) {
    if (!isRecord(value)) return { ok: false, field: "doc" };
    const { dishes, cents } = value;
    if (typeof dishes !== "number" || !Number.isSafeInteger(dishes) || dishes < 1)
      return { ok: false, field: "dishes" };
    if (typeof cents !== "number" || !Number.isSafeInteger(cents) || cents < 1)
      return { ok: false, field: "cents" };
    const extra = Object.keys(value).find((key) => key !== "dishes" && key !== "cents");
    if (extra !== undefined) return { ok: false, field: extra };
    return { ok: true, doc: { dishes, cents } };
  },
});
