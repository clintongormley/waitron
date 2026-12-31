import { STAFFING_STRINGS } from "./strings.js";
import { beforeEach, afterEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import type { Cost } from "@waitron/workforce";
import "./rota-cost.js";

const ana: Cost = {
  totalCents: 71185,
  lines: [
    { kind: "normal", minutes: 1800, hourCents: 1200, cents: 36000 },
    { kind: "holidays", cents: 5234 },
    { kind: "extra_paid", minutes: 240, hourCents: 1500, cents: 6000 },
    { kind: "night", minutes: 240, basisPoints: 2500, cents: 1200 },
    { kind: "public_holiday", minutes: 360, basisPoints: 7500, cents: 5400 },
    { kind: "social_security", basisPoints: 3223, cents: 17351 },
  ],
  leftOut: [],
};

let panel: HTMLElementTagNameMap["rota-cost"];
beforeEach(() => {
  panel = document.createElement("rota-cost");
});
afterEach(() => {
  panel.remove();
  setLocale("en");
});

it("shows only planned hours for someone without a contract or a cost read", async () => {
  setLocale("en");
  panel.person = { plannedMinutes: 375, contractedMinutes: null };
  document.body.append(panel);
  await panel.updateComplete;
  expect(panel.shadowRoot?.textContent?.trim().replace(/\s+/g, " ")).toBe("Hours 6 h 15 min");
  expect(panel.shadowRoot?.querySelector("wt-sum-lines")).toBeNull();
});

it("shows Ana's contracted hours and all six amounts from her weekly cost", async () => {
  setLocale("en");
  panel.person = { plannedMinutes: 2040, contractedMinutes: 1800 };
  panel.cost = ana;
  document.body.append(panel);
  await panel.updateComplete;
  expect(panel.shadowRoot?.textContent?.trim().replace(/\s+/g, " ") ?? "").toContain(
    "Planned / contract 34 / 30 h",
  );
  const sum = panel.shadowRoot!.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  expect(
    Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (node) => node.textContent!.trim()),
  ).toEqual([
    "30 h at €12.00",
    "€360.00",
    "Paid holidays",
    "€52.34",
    "4 h extra at €15.00",
    "€60.00",
    "4 h at night, 25% more",
    "€12.00",
    "6 h on public holidays, 75% more",
    "€54.00",
    "Social security, 32.23%",
    "€173.51",
    "Staff cost",
    "€711.85",
  ]);
});

it("keeps the box's amounts and leaves mixed rates out of the labels", async () => {
  setLocale("en");
  panel.cost = {
    totalCents: 79450,
    leftOut: [],
    lines: [
      { kind: "normal", minutes: 2400, hourCents: null, cents: 44301 },
      { kind: "holidays", cents: 6441 },
      { kind: "extra_time_off", minutes: 360, cents: 7611 },
      { kind: "night", minutes: 375, basisPoints: null, cents: 1731 },
      { kind: "social_security", basisPoints: null, cents: 19366 },
    ],
  };
  document.body.append(panel);
  await panel.updateComplete;
  const sum = panel.shadowRoot?.querySelector("wt-sum-lines");
  await sum?.updateComplete;
  expect(sum?.lines).toEqual([
    { label: "40 h of work", value: "€443.01" },
    { label: "Paid holidays", value: "€64.41" },
    { label: "6 h extra, as time off", value: "€76.11" },
    { label: "6 h 15 min at night", value: "€17.31" },
    { label: "Social security", value: "€193.66" },
  ]);
  expect(sum?.total).toBe("€794.50");
});

it("uses the Spanish catalogue and local number formatting for the same six lines", async () => {
  setLocale("es");
  panel.cost = ana;
  document.body.append(panel);
  await panel.updateComplete;
  const sum = panel.shadowRoot!.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  const words = STAFFING_STRINGS.es;
  expect(
    Array.from(sum.shadowRoot!.querySelectorAll("dt,dd"), (node) =>
      node.textContent!.trim().replace(/\s/g, " "),
    ),
  ).toEqual([
    words["staffing.cost.normal"].replace("{time}", "30 h").replace("{price}", "12,00 €"),
    "360,00 €",
    words["staffing.cost.holidays"],
    "52,34 €",
    words["staffing.cost.extra"].replace("{time}", "4 h").replace("{price}", "15,00 €"),
    "60,00 €",
    words["staffing.cost.more"]
      .replace("{label}", words["staffing.cost.night"].replace("{time}", "4 h"))
      .replace("{rate}", "25 %"),
    "12,00 €",
    words["staffing.cost.more"]
      .replace("{label}", words["staffing.cost.public_holiday"].replace("{time}", "6 h"))
      .replace("{rate}", "75 %"),
    "54,00 €",
    words["staffing.cost.rate"]
      .replace("{label}", words["staffing.cost.social_security"])
      .replace("{rate}", "32,23 %"),
    "173,51 €",
    words["staffing.cost.total"],
    "711,85 €",
  ]);
});
