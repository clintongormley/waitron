import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { paidOrder } from "./order-detail-dialog.test-fixture.js";
import { setLocale } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { OrderDetailDto } from "../api/orders-api.js";
import "./order-detail-dialog.js";
import type { OrderDetailDialog } from "./order-detail-dialog.js";

const dish = (name: string, quantity: string, total: string | null) => ({
  name,
  variantName: null,
  quantity,
  total,
});
const NIGHTS: OrderDetailDto["takenOffByBox"] = [
  {
    at: "2026-12-25T04:00:00.000Z",
    dishes: [
      { ...dish("Octopus", "1.000", "18.00"), variantName: "Large" },
      dish("Croquettes", "2.000", "12.00"),
    ],
  },
  {
    at: "2026-12-26T04:00:00.000Z",
    dishes: [
      { ...dish("Hake", "0.350", "7.00"), hardwareUnit: "kg" },
      dish("Bread", "1.000", null),
      dish("Coffee", "2.000", null),
    ],
  },
];
const LINE: OrderDetailDto["lines"][number] = {
  ...dish("Water", "1.000", null),
  lineNo: 1,
  total: "2.00",
  listUnitPrice: null,
  creditedTo: "a",
  creditedToName: "Ana",
  sent: false,
  sentNutrition: null,
};
const FIRST = [
  "Taken off by the box · Yesterday 05:00",
  "Octopus (Large) — €18.00",
  "Croquettes × 2 — €12.00",
];
const SECOND = ["Taken off by the box · Today 05:00", "Hake 350 g — €7.00", "Bread", "Coffee × 2"];

/** The heading and lines of each section of a cancelled order. */
async function sections(more: Partial<OrderDetailDto> = {}): Promise<string[][]> {
  const { detail } = paidOrder();
  const shown = {
    ...detail,
    row: { ...detail.row, status: "cancelled" },
    timeZone: "Europe/Madrid",
    takenOffByBox: NIGHTS,
    ...more,
  };
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    api: { getOrder: async () => shown, liveData: new LiveData() } as unknown as DashboardApi,
    orderId: "bill-1",
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("section")).not.toBeNull());
  const shownSections = [...el.shadowRoot!.querySelectorAll("section")].filter((section) =>
    section.checkVisibility(),
  );
  return shownSections.map((section) =>
    [...section.querySelectorAll("h3, li")].map((part) =>
      part.textContent!.replace(/\s+/g, " ").trim(),
    ),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T09:20:00Z") });
  setLocale("en-GB");
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("es-ES");
});

it("lists the dishes the box took off, a section a night, and hides the empty sections", async () => {
  expect(await sections()).toEqual([FIRST, SECOND]);
});

it("puts them after the items that stayed, which still say who served them", async () => {
  expect(await sections({ lines: [LINE] })).toEqual([
    ["Items", "Water — €2.00 · Served by Ana"],
    FIRST,
    SECOND,
  ]);
});

it("keeps Items, Invoices and Payments that hold something", async () => {
  const shown = await sections({
    discounts: [{ reasonName: "Regular", takes: "1.00" }] as OrderDetailDto["discounts"],
    invoices: [
      {
        kind: "invoice",
        number: "A/1",
        saleId: "s",
        issueDay: "2026-12-25",
        issuedAt: "2026-12-25T04:00:00Z",
        total: "1.00",
        rungBy: null,
      },
    ],
    tenders: [{ method: "cash", amount: "1.00", tip: "0.00" }],
  });
  expect(shown.map(([heading]) => heading)).toEqual([
    "Items",
    FIRST[0],
    SECOND[0],
    "Invoices",
    "Payments",
  ]);
});

it("keeps the empty sections of an order the box took nothing off", async () => {
  expect(await sections({ takenOffByBox: [] })).toEqual([["Items"], ["Invoices"], ["Payments"]]);
});

it.each([
  ["es-ES", "Quitados por el servidor · Hoy 05:00"],
  ["ca-ES", "Trets pel servidor · Avui 05:00"],
  ["ca-ES-valencia", "Trets pel servidor · Hui 05:00"],
  ["gl-ES", "Retirados polo servidor · Hoxe 05:00"],
  ["eu-ES", "Waitron zerbitzariak kenduta · Gaur 05:00"],
])("heads the section in %s", async (locale, heading) => {
  setLocale(locale);
  expect((await sections()).at(-1)![0]).toBe(heading);
});
