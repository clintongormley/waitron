import { afterEach, expect, it } from "vitest";
import { countOf } from "../widgets/count-text.js";
import type { StringKey } from "./strings.js";
import { fill, setLocale, t } from "./t.js";

afterEach(() => setLocale("en"));

const locales = ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"];

/** What the selection bar relies on: it keeps a label's first word whole when it cuts the rest, and
 * breaks a label only after its ", ". */
it.each(locales)(
  "starts every selection count with the number, and has one break, in %s",
  (locale) => {
    setLocale(locale);
    const units = (count: number) =>
      count === 1
        ? t("units.selected_one")
        : t("units.selected_count").replace("{count}", String(count));
    for (const count of [0, 1, 2, 500]) {
      const number = count === 1 ? /^(1|Bat) \S/ : new RegExp(`^${count} \\S`);
      const products = countOf("folders.selected", count);
      for (const label of [products, countOf("find.selected", count), units(count)]) {
        expect(label).toMatch(number);
        expect(label).not.toContain(", ");
      }
      for (const [key, hidden] of [
        ["folders.selected_hidden_one", /^(1|bat) \S/],
        ["folders.selected_hidden", /^12 \S/],
      ] as [StringKey, RegExp][]) {
        const parts = fill(key, { selected: products, hidden: "12" }).split(", ");
        expect(parts).toEqual([products, expect.stringMatching(hidden)]);
      }
    }
  },
);
