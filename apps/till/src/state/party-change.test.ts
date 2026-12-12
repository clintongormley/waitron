import { afterEach, describe, expect, it } from "vitest";
import type { TableState } from "../api/floor-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { partyChangeMessage, tableLabels } from "./party-change.js";

const startLocale = currentLocale();
afterEach(() => setLocale(startLocale));

const tableRow = (id: string, label: string): TableState => ({
  id,
  label,
  zoneId: "z1",
  state: "free",
  condition: "free",
  hasOpenTab: false,
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party: null,
  shortName: label,
});

const tables = [tableRow("t4", "4"), tableRow("t9", "9"), tableRow("b1", "B1")];

describe("partyChangeMessage", () => {
  it("names the party's tables by their own names alone, several as a list", () => {
    expect(
      partyChangeMessage({
        tables: tableLabels(tables, ["t4"]),
        kind: "tables",
        now: tableLabels(tables, ["t4", "t9"]),
      }),
    ).toBe("Another device changed 4, so it has been reloaded. The party is now at 4 and 9.");
    expect(
      partyChangeMessage({
        tables: tableLabels(tables, ["t4", "b1"]),
        kind: "tables",
        now: tableLabels(tables, ["b1"]),
      }),
    ).toBe("Another device changed 4 and B1, so it has been reloaded. The party is now at B1.");
  });

  it.each(["ca-ES", "ca-ES-valencia"])("names both destination tables in %s", (locale) => {
    setLocale(locale);
    const changed = t("party.changed", locale);
    const moved = t("party.changed_tables", locale);
    expect(changed).not.toBe(t("party.changed", "en"));
    expect(moved).not.toBe(t("party.changed_tables", "en"));
    expect(
      partyChangeMessage({
        tables: tableLabels(tables, ["t4"]),
        kind: "tables",
        now: tableLabels(tables, ["t9", "b1"]),
      }),
    ).toBe(`${changed.replace("{table}", "4")} ${moved.replace("{tables}", "9 i B1")}`);
  });

  it("names the tables the same way in Spanish", () => {
    setLocale("es");
    expect(
      partyChangeMessage({
        tables: tableLabels(tables, ["t4"]),
        kind: "tables",
        now: tableLabels(tables, ["t4", "t9"]),
      }),
    ).toBe(
      `${t("party.changed").replace("{table}", "4")} ${t("party.changed_tables").replace("{tables}", "4 y 9")}`,
    );
  });
});
