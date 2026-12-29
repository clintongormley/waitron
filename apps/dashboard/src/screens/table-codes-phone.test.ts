import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import * as codes from "./table-codes-page.test-helpers.js";
const { live, openPaper, paperWindow, phoneDefaults, zone } = codes;

afterEach(cleanupWidgets);

it("offers each eligible till once across the department and sends named or unrestricted choices", async () => {
  const bar = { id: "b", name: "Bar till", profile: "Staff" };
  const patio = { id: "p", name: "Patio till", profile: "Counter" };
  const opened = await openPaper({
    departmentId: "restaurant",
    ...live(
      zone("Bar", { devices: [bar] }),
      zone("Patio", { devices: [bar, patio] }),
      zone("Shop", { departmentId: "shop", devices: [{ ...bar, id: "s", name: "Shop till" }] }),
    ),
  });
  const { el, root } = opened;
  const edits: unknown[] = [];
  el.addEventListener("department-phone-change", (event) =>
    edits.push((event as CustomEvent).detail),
  );
  el.phoneDraft = {
    phone: { ...phoneDefaults, orderDeviceIds: ["b"] },
    zones: [
      { id: "bar", name: "Bar", tablePayFirst: false },
      { id: "patio", name: "Patio", tablePayFirst: false },
    ],
    refusal: { field: "orderDeviceIds", message: "Till unavailable" },
  };
  await el.updateComplete;
  const picker = root.querySelector("wt-combobox");
  expect(picker?.values).toEqual(["b"]);
  expect(picker?.error).toBe("Till unavailable");
  expect(picker?.options.map(({ label }) => label)).toEqual(["Bar till", "Patio till", "Any till"]);
  await page.getByRole("combobox", { name: /Orders are accepted on/ }).click();
  expect(
    [...picker!.shadowRoot!.querySelectorAll("[role=option]")].map((row) =>
      [...row.querySelectorAll(".option-label, .option-description")].map(codes.words),
    ),
  ).toEqual([["Bar till", "Staff"], ["Patio till", "Counter"], ["Any till"]]);
  for (const name of ["Patio till", "Any till", "Bar till"])
    await page.getByRole("option", { name: new RegExp(name) }).click();
  expect(edits).toEqual([
    { phone: { orderDeviceIds: ["b", "p"] } },
    { phone: { orderDeviceIds: [] } },
    { phone: { orderDeviceIds: ["b"] } },
  ]);
  await userEvent.keyboard("{Escape}");
  edits.length = 0;
  const [barZone, patioZone] = el.phoneDraft.zones;
  el.phoneDraft = {
    ...el.phoneDraft,
    zones: [barZone!, { ...patioZone!, approveEveryOrder: true, orderDeviceIds: [] }],
    refusal: { zoneId: "patio", field: "orderDeviceIds", message: "Till unavailable" },
  };
  await el.updateComplete;
  const sections = [...root.querySelectorAll("wt-disclosure")];
  expect(sections.map((section) => section.heading)).toEqual(["Bar", "Patio"]);
  const [same, own] = sections;
  expect(same!.summary).toBe("Same as the department");
  expect(same!.open).toBe(false);
  expect(own!.open).toBe(true);
  expect(own!.summaryFields.map(({ value }) => value)).toEqual(["Every order", "Any till"]);
  const till = own!.querySelector("wt-combobox")!;
  expect(till.error).toBe("Till unavailable");
  expect(till.options[0]?.valueLabel).toBe("Bar till");
  const controls = [...own!.querySelectorAll("wt-segmented-control")];
  expect(controls.map((c) => [c.value, c.inheritedValue])).toEqual([
    ["", "on"],
    ["", "off"],
    ["every", "first"],
  ]);
  await page.elementLocator(controls[0]!).getByRole("radio", { name: "Off" }).click();
  await page.elementLocator(controls[1]!).getByRole("radio", { name: "On" }).click();
  const approval = page.elementLocator(controls[2]!);
  await approval.getByRole("radio", { name: /Inherit/ }).click();
  await page.elementLocator(till).getByRole("combobox").click();
  for (const name of ["Patio till", "Any till", "Inherit"])
    await page.getByRole("option", { name: new RegExp(name) }).click();
  expect(edits).toEqual([
    { zones: { patio: { tableOrdering: "off" } } },
    { zones: { patio: { phonePayment: true } } },
    { zones: { patio: { approveEveryOrder: null } } },
    { zones: { patio: { orderDeviceIds: ["p"] } } },
    { zones: { patio: { orderDeviceIds: [] } } },
    { zones: { patio: { orderDeviceIds: null } } },
  ]);
  await userEvent.keyboard("{Escape}");
  el.phoneDraft = { ...el.phoneDraft, phone: { ...phoneDefaults, orderDeviceIds: ["p"] } };
  await el.updateComplete;
  expect(same!.querySelector("wt-combobox")!.options[0]?.valueLabel).toBe("Any till");
  el.phoneDraft = {
    phone: { ...phoneDefaults, approveEveryOrder: true },
    zones: [{ ...barZone!, approveEveryOrder: false, tablePayFirst: true }],
    refusal: { field: "phonePayment", message: "Conflict" },
  };
  await el.updateComplete;
  expect
    .soft(root.querySelector("wt-switch[name=phonePayment]")?.getAttribute("aria-invalid"))
    .toBe("true");
  expect.soft(root.querySelector("wt-price-input")).toBeTruthy();
  expect.soft(root.textContent).toContain("Bar is paid before the order is sent.");
  expect
    .soft(root.textContent)
    .toContain("And any order that takes a table over either limit in 10 minutes");
  await userEvent.click(opened.pageButton("Print codes…"));
  await expect.poll(paperWindow(opened).chosen).toBe("Patio");
});

it("explains a zone restriction without marking the switch or zone choice invalid", async () => {
  const { el, root } = await openPaper({ departmentId: "restaurant", ...live(zone("Bar")) });
  const message = "Bar takes orders from phones and is paid before sending.";
  const draft = {
    phone: { ...phoneDefaults, phoneOrders: true, phonePayment: false },
    zones: [{ id: "bar", name: "Bar", tablePayFirst: true }],
  };
  const refusal = { field: "phonePayment", zoneConflict: true, message } as const;
  el.phoneDraft = { ...draft, refusal };
  await el.updateComplete;
  const toggle = root.querySelector("wt-switch[name=phonePayment]")!;
  await expect.poll(() => root.activeElement === toggle).toBe(true);
  expect.soft(toggle.hasAttribute("aria-invalid")).toBe(false);
  expect.soft(toggle.shadowRoot!.querySelector("input")!).toHaveAccessibleDescription(message);
  const hint = toggle.parentElement!.querySelector("p")!;
  expect(hint.textContent).toBe(message);
  expect.soft(getComputedStyle(hint).color).toBe(getComputedStyle(root.querySelector("h2")!).color);

  el.phoneDraft = { ...draft, refusal: { ...refusal, zoneId: "bar" } };
  await el.updateComplete;
  const section = root.querySelector("wt-disclosure")!;
  const choice = section.querySelector("wt-segmented-control[name=phonePayment]")!;
  expect(section.open).toBe(true);
  await expect.poll(() => root.activeElement === choice).toBe(true);
  expect.soft(choice).toHaveProperty("error", "");
  expect.soft(choice).toHaveProperty("hint", message);
});

it.each([false, true])(
  "edits ordering and payment independently with approveEveryOrder=%s",
  async (approveEveryOrder) => {
    const { el, root } = await openPaper({ departmentId: "restaurant", ...live(zone("Bar")) });
    const edits: unknown[] = [];
    el.addEventListener("department-phone-change", (event) =>
      edits.push((event as CustomEvent).detail),
    );
    const phoneOrders = !approveEveryOrder;
    const phonePayment = approveEveryOrder;
    const phone = { ...phoneDefaults, phoneOrders, phonePayment, approveEveryOrder };
    el.phoneDraft = { phone, zones: [] };
    await el.updateComplete;
    expect(root.querySelectorAll("wt-price-input,wt-number-stepper")).toHaveLength(
      approveEveryOrder ? 0 : 2,
    );
    if (!approveEveryOrder) {
      const dishes = page.getByRole("textbox", { name: "Dishes and drinks" });
      const amount = page.getByRole("textbox", { name: "Amount" });
      await expect.element(dishes).toHaveValue("20");
      await expect.element(amount).toHaveValue("150.00");
      await dishes.fill("0");
      await amount.fill("1.234");
      await dishes.fill("");
      await amount.fill("");
      const empty = { ...phone, approvalDishes: 0, approvalCents: 0 };
      el.phoneDraft = { phone: empty, zones: [], attempted: true };
      await el.updateComplete;
      expect(root.querySelector("wt-number-stepper")?.error).toBe(EMPTY_REQUIRED);
      expect(root.querySelector("wt-price-input")?.error).toBe(EMPTY_REQUIRED);
      await dishes.fill("13");
      await amount.fill("42.05");
      expect(edits.splice(0)).toEqual([
        { phone: { approvalDishes: 0 } },
        { phone: { approvalCents: 0 } },
        { phone: { approvalDishes: 0 } },
        { phone: { approvalCents: 0 } },
        { phone: { approvalDishes: 13 } },
        { phone: { approvalCents: 4205 } },
      ]);
    }
    const switches = [...root.querySelectorAll("wt-switch")];
    expect(switches.map((s) => s.checked)).toEqual([phoneOrders, approveEveryOrder]);
    await page.getByRole("switch", { name: "Guests can order from their phones" }).click();
    await page.getByRole("switch", { name: "Guests can pay from their phones" }).click();
    const name = approveEveryOrder ? "First order" : "Every order";
    await page.getByRole("radio", { name }).click();
    expect(edits).toEqual([
      { phone: { phoneOrders: approveEveryOrder } },
      { phone: { phonePayment: !approveEveryOrder } },
      { phone: { approveEveryOrder: !approveEveryOrder } },
    ]);
  },
);
