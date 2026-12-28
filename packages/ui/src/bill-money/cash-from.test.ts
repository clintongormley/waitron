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

it("requires a choice and offers cash outside a drawer last", async () => {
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
    { value: "none", label: "Not from a drawer", fixed: true },
  ]);
  await field.updateComplete;
  field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await field.updateComplete;
  const rows = field.shadowRoot!.querySelectorAll('[role="option"]');
  expect([...rows].map((row) => row.textContent!.trim())).toEqual([
    "Bar drawer",
    "Side drawer",
    "Not from a drawer",
  ]);
  draw("", true);
  expect(field.error).toBe("That drawer is unavailable.");
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "none" } }));
  expect(choose).toHaveBeenCalledWith("none");
  draw("none");
  expect(field.invalid).toBe(false);
  expect(field.error).toBe("");
  expect(field.value).toBe("none");
  render(
    ui.cashFrom({
      ...{ locale: "en-GB", drawers, value: "", attempted: false, busy: false, choose },
      drawersOnly: true,
    }),
    root,
  );
  expect(root.querySelector("wt-combobox")!.options.map((o) => o.value)).toEqual(["bar", "side"]);
});

it("offers Outside Waitron last for bookings and keeps the supplied drawer order", async () => {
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
        outsideWaitron: true,
      }),
      root,
    );
  draw([...drawers].reverse());
  const field = root.querySelector("wt-combobox")!;
  expect(field.label).toBe("Where the money comes from");
  expect(field.error).toBe("Choose where the money comes from.");
  await field.updateComplete;
  field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await field.updateComplete;
  const rows = field.shadowRoot!.querySelectorAll('[role="option"]');
  expect([...rows].map((row) => row.textContent!.trim())).toEqual([
    "Side drawer",
    "Bar drawer",
    "Outside Waitron",
  ]);
  draw(drawers.slice(0, 1));
  expect(field.options.map((option) => option.value)).toEqual(["bar", "none"]);
  draw([]);
  expect(root.querySelector("wt-combobox")).toBeNull();
  expect(root.textContent).toContain("Where the money comes from");
  expect(root.textContent).toContain("Outside Waitron");
});
