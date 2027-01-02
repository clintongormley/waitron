import { afterEach, expect, it, vi } from "vitest";
import * as ui from "../index.js";
import { render } from "lit";
import { cleanup, mount } from "../test-helpers.js";

const key = "waitron-dashboard-document-printer:drawer";
const drawers = [
  { id: "bar", name: "Bar" },
  { id: "side", name: "Side" },
];

afterEach(() => {
  vi.restoreAllMocks();
  ui.rememberRefundDrawer("");
  localStorage.removeItem(key);
});

it("starts with the last eligible Dashboard drawer and keeps it for cash outside a drawer", () => {
  localStorage.setItem(key, "bar");
  expect(ui.readRefundDrawer(drawers)).toBe("bar");
  ui.rememberRefundDrawer("side");
  ui.rememberRefundDrawer("none");
  expect(localStorage.getItem(key)).toBe("side");
  expect(ui.readRefundDrawer(drawers.slice(0, 1))).toBeNull();
  expect(ui.readRefundDrawer(drawers)).toBe("side");
});

it("starts on the only drawer, or else the last one used while it is listed", () => {
  const office = { id: "office", name: "Office" };
  expect(ui.startingDrawer([])).toBe("");
  expect(ui.startingDrawer(drawers)).toBe("");
  localStorage.setItem(key, "side");
  expect(ui.startingDrawer(drawers)).toBe("side");
  expect(ui.startingDrawer([office])).toBe("office");
  expect(ui.startingDrawer([office, drawers[0]!])).toBe("");
});

it("keeps the most recent drawer in this session when storage refuses a write", () => {
  localStorage.setItem(key, "bar");
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new Error("full");
  });
  ui.rememberRefundDrawer("side");
  expect(ui.readRefundDrawer(drawers)).toBe("side");
  ui.rememberRefundDrawer("bar");
  expect(ui.readRefundDrawer(drawers)).toBe("bar");
  vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => {
    throw new Error("blocked");
  });
  expect(ui.readRefundDrawer(drawers)).toBeNull();
});

afterEach(cleanup);

it("requires a choice and offers only drawers", async () => {
  const root = await mount("<section></section>");
  const choose = vi.fn();
  const draw = (value: string, unavailable = false) =>
    render(
      ui.cashFrom({
        locale: "en-GB",
        drawers,
        value,
        attempted: true,
        unavailable,
        busy: false,
        choose,
      }),
      root,
    );
  draw("");
  const field = root.querySelector("wt-combobox")!;
  expect(field?.label).toBe("Cash from");
  expect(field.required).toBe(true);
  expect(field.invalid).toBe(true);
  expect(field.error).toBe("");
  expect(field.options).toEqual([
    { value: "bar", label: "Bar drawer" },
    { value: "side", label: "Side drawer" },
  ]);
  await field.updateComplete;
  field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await field.updateComplete;
  const rows = field.shadowRoot!.querySelectorAll('[role="option"]');
  expect([...rows].map((row) => row.textContent!.trim())).toEqual(["Bar drawer", "Side drawer"]);
  draw("", true);
  expect(field.error).toBe("That drawer is unavailable.");
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "side" } }));
  expect(choose).toHaveBeenCalledWith("side");
  draw("side");
  expect(field.invalid).toBe(false);
  expect(field.error).toBe("");
  expect(field.value).toBe("side");
});

it("lists only drawers in the supplied order under the booking field label", async () => {
  const root = await mount("<section></section>");
  const draw = (available: typeof drawers) =>
    render(
      ui.cashFrom({
        locale: "en-GB",
        drawers: available,
        value: "",
        attempted: true,
        busy: false,
        choose: vi.fn(),
        drawerLabel: "Cash from",
      }),
      root,
    );
  draw([...drawers].reverse());
  const field = root.querySelector("wt-combobox")!;
  expect(field.label).toBe("Cash from");
  expect(field.invalid).toBe(true);
  expect(field.error).toBe("");
  await field.updateComplete;
  field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await field.updateComplete;
  const rows = field.shadowRoot!.querySelectorAll('[role="option"]');
  expect([...rows].map((row) => row.textContent!.trim())).toEqual(["Side drawer", "Bar drawer"]);
  draw(drawers.slice(0, 1));
  expect(field.options.map((option) => option.value)).toEqual(["bar"]);
});
