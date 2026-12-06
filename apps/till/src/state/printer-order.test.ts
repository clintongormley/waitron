import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import type { EquipmentItem, RoleEquipment } from "../api/device-session-api.js";
import { byDefaultThenName, roleChoices } from "./printer-order.js";

const names = (list: { name: string }[]) => list.map((each) => each.name);
const printers = (...list: string[]) => list.map((name) => ({ name }));

afterEach(() => setLocale("en"));

describe("byDefaultThenName", () => {
  it("puts the default first, then the rest by name, accents and case aside", () => {
    setLocale("es");
    const arrived = printers("Kitchen", "Zeta", "beta", "Álvaro");
    const ordered = byDefaultThenName(arrived, (each) => each.name === "Zeta");
    expect(names(ordered)).toEqual(["Zeta", "Álvaro", "beta", "Kitchen"]);
    expect(names(arrived)).toEqual(["Kitchen", "Zeta", "beta", "Álvaro"]);
  });

  it("with no default, is just by name", () => {
    expect(names(byDefaultThenName(printers("b", "A", "c"), () => false))).toEqual(["A", "b", "c"]);
  });

  it("compares the numbers in names as numbers", () => {
    const arrived = printers("Printer 10", "Printer 2", "printer 3");
    expect(names(byDefaultThenName(arrived, () => false))).toEqual([
      "Printer 2",
      "printer 3",
      "Printer 10",
    ]);
  });

  it("compares names in the till's current language", () => {
    const arrived = printers("Oca", "Ñandú", "Nube");
    setLocale("es");
    expect(names(byDefaultThenName(arrived, () => false))).toEqual(["Nube", "Ñandú", "Oca"]);
    setLocale("en");
    expect(names(byDefaultThenName(arrived, () => false))).toEqual(["Ñandú", "Nube", "Oca"]);
  });

  it("keeps the arrival order of two printers with the same name", () => {
    const arrived = [
      { name: "Bar", id: "2" },
      { name: "Bar", id: "1" },
    ];
    expect(byDefaultThenName(arrived, () => false).map((each) => each.id)).toEqual(["2", "1"]);
  });
});

describe("roleChoices", () => {
  const item = (name: string) => ({ id: name, name }) as EquipmentItem;
  const role = (kind: RoleEquipment["role"]) =>
    ({
      role: kind,
      default: item("Zeta"),
      choices: [item("Kitchen"), item("Zeta"), item("Bar")],
    }) as RoleEquipment;

  it("orders a printer role around its profile's default", () => {
    expect(names(roleChoices(role("payment_slip")))).toEqual(["Zeta", "Bar", "Kitchen"]);
  });

  it("leaves card readers as sent", () => {
    expect(names(roleChoices(role("card_terminal")))).toEqual(["Kitchen", "Zeta", "Bar"]);
  });
});
