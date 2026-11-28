import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillWaiterFloat } from "./till-waiter-float.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { TillShell } from "../widgets/till-shell.js";
import "../till-app.js";
import { mountEquipmentApp, signIn } from "../../test/equipment-app.js";

const previousLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

const initial = {
  floatId: "float",
  canAdd: true,
  taken: "120.00",
  guestCash: "83.40",
  expected: "203.40",
  paymentCount: 6,
  additions: [
    { amount: "100.00", at: "2026-11-28T11:58:00.000Z" },
    { amount: "20.00", at: "2026-11-28T14:35:00.000Z" },
  ],
};
const count = { counted: "200.00", expected: "203.40", difference: "-3.40", recounted: false };

it("opens a withdrawal from More and replaces the suggested amount when staff type", async () => {
  setLocale("en-GB");
  const withdraw = vi.fn().mockResolvedValue({ floatId: "float", printerId: "bar" });
  const { el } = await mountEquipmentApp({
    readWaiterFloat: vi.fn().mockResolvedValue({ float: null }),
    withdrawWaiterFloat: withdraw,
    getDeviceEquipment: vi.fn().mockResolvedValue({
      roles: [{ role: "cash_drawer", resolved: { id: "bar", name: "Bar drawer" } }],
      drawerPrinterId: "bar",
      opensDrawer: true,
    }),
  });
  await signIn(el);
  const menu = () =>
    el.shadowRoot
      ?.querySelector("till-shell")
      ?.shadowRoot?.querySelector('[data-test="more-menu"]');
  await vi.waitFor(() => expect(menu()?.shadowRoot?.querySelector("button")).toBeTruthy());
  await userEvent.click(menu()!.shadowRoot!.querySelector("button")!);
  await userEvent.click(page.getByRole("button", { name: "Take a float", exact: true }));

  const panel = el.shadowRoot!.querySelector<TillWaiterFloat>("till-waiter-float")!;
  await panel.updateComplete;
  const amount = panel.shadowRoot!.querySelector("wt-amount-block")!;
  expect(amount.textContent).toContain("€100.00");
  const quick = panel.shadowRoot!.querySelector("wt-choice-tile")!;
  expect(amount.getBoundingClientRect().bottom).toBeLessThan(quick.getBoundingClientRect().top);
  const tile = quick.shadowRoot!.querySelector("button")!;
  const drawer = panel.shadowRoot!.querySelector("wt-card")!;
  expect(drawer.getBoundingClientRect().height).toBe(48);
  expect(getComputedStyle(drawer.shadowRoot!.querySelector(".card")!).borderTopLeftRadius).toBe(
    "8px",
  );
  expect(tile.getBoundingClientRect().height).toBe(48);
  await userEvent.keyboard("20{Enter}");
  expect(withdraw).toHaveBeenCalledExactlyOnceWith({
    amount: "20.00",
    floatId: null,
    printerId: "bar",
    submissionId: expect.any(String),
  });
});

it("shows a waiter what they hold in More, with settlement available on the drawer's till", async () => {
  setLocale("en-GB");
  const api = { readWaiterFloat: vi.fn().mockResolvedValue({ float: initial }) };
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    operatorName: "Ana Ruiz",
    waiterFloat: { api, session: 1, canMove: true },
  });
  const menu =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-test="more-menu"]',
    )!;
  const open = vi.fn();
  el.addEventListener("open-waiter-float", (event) => open((event as CustomEvent).detail));
  menu.show();
  await vi.waitFor(() => expect(page.getByText("You should hold")).toBeVisible());
  await expect.element(page.getByText("€203.40")).toBeVisible();
  const first = page.getByText("Your float", { exact: true }).element();
  const next = page.getByText("Cash you took from guests", { exact: true }).element();
  expect(
    next.getBoundingClientRect().top - first.getBoundingClientRect().top,
  ).toBeGreaterThanOrEqual(22);
  const settle = page.getByRole("button", { name: "Settle", exact: true });
  expect(parseFloat(getComputedStyle(settle.element()).borderTopWidth)).toBeGreaterThan(0);
  expect(getComputedStyle(settle.element()).justifyContent).toBe("center");
  await userEvent.click(settle);
  expect(open).toHaveBeenCalledWith({ floatId: "float", mode: "settle", opener: menu });

  el.waiterFloat = { api, session: 1, canMove: false };
  await el.updateComplete;
  menu.show();
  await expect.element(page.getByText("€203.40")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Settle", exact: true }))
    .not.toBeInTheDocument();
});

it("reveals the expected cash after saving the blind count and submits only one recount", async () => {
  setLocale("en-GB");
  const saved = { count, summary: initial, printerId: "bar", timeZone: "UTC" };
  const api = {
    withdrawWaiterFloat: vi.fn(),
    startWaiterFloatCount: vi.fn().mockResolvedValue({ count: null, printerId: "bar" }),
    saveWaiterFloatCount: vi
      .fn()
      .mockImplementation((_target, kind, counted) =>
        Promise.resolve(
          kind === "count"
            ? saved
            : { ...saved, count: { ...count, counted, difference: "-0.40", recounted: true } },
        ),
      ),
    finishWaiterFloat: vi.fn().mockResolvedValue({
      ...count,
      counted: "203.00",
      difference: "-0.40",
      recounted: true,
      printerId: "bar",
    }),
  };
  const { el } = await mountWidget<TillWaiterFloat>("till-waiter-float", {
    api,
    printerId: "bar",
    printerName: "Bar drawer",
    operatorName: "Ana Ruiz",
    intent: { floatId: "float", mode: "settle", opener: null },
  });
  const closed = vi.fn();
  el.addEventListener("waiter-float-dismiss", closed);
  await expect
    .element(page.getByText("Waitron shows what it expected after you save."))
    .toBeVisible();
  expect(el.shadowRoot!.textContent).not.toContain("€203.40");
  await expect
    .element(
      page.getByText("The drawer opens by itself. If it stays shut, use the key.", {
        exact: false,
      }),
    )
    .toBeVisible();
  const hint = page.getByText("Waitron shows what it expected after you save.").element();
  expect(getComputedStyle(hint).fontSize).toBe("14px");
  await userEvent.keyboard("200{Enter}");
  await expect.element(page.getByText("€203.40")).toBeVisible();
  await expect.element(page.getByText("Short by")).toBeVisible();
  await expect.element(page.getByText("6 payments")).toBeVisible();
  expect(getComputedStyle(page.getByText("You counted", { exact: true }).element()).fontSize).toBe(
    "16px",
  );
  const result = el.shadowRoot!.querySelector("wt-card")!;
  expect(getComputedStyle(result.shadowRoot!.querySelector(".card")!).borderTopLeftRadius).toBe(
    "12px",
  );
  await expect
    .element(page.getByText("€200.00 goes into the Bar drawer.", { exact: false }), {
      timeout: 2000,
    })
    .toBeVisible();
  await expect.element(page.getByText("€100.00 at 11:58 · €20.00 at 14:35")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Count again" }));
  expect(el.shadowRoot!.textContent).not.toContain("€203.40");
  await userEvent.keyboard("203{Enter}");
  await expect.element(page.getByText("€0.40")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Count again" })).not.toBeInTheDocument();
  expect(api.saveWaiterFloatCount.mock.calls).toEqual([
    [{ floatId: "float", printerId: "bar" }, "count", "200.00"],
    [{ floatId: "float", printerId: "bar" }, "recount", "203.00"],
  ]);
  await userEvent.click(page.getByRole("button", { name: "Finish · float settled" }));
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(api.finishWaiterFloat).toHaveBeenCalledExactlyOnceWith({
    floatId: "float",
    printerId: "bar",
  });
});

it("shows the difference that Finish saved when guest cash arrived after the count", async () => {
  setLocale("en-GB");
  const saved = { count, summary: initial, printerId: "bar", timeZone: "UTC" };
  const api = {
    withdrawWaiterFloat: vi.fn(),
    startWaiterFloatCount: vi.fn().mockResolvedValue(saved),
    saveWaiterFloatCount: vi.fn(),
    finishWaiterFloat: vi.fn().mockResolvedValue({
      ...count,
      expected: "218.40",
      difference: "-18.40",
      printerId: "bar",
    }),
  };
  const { el } = await mountWidget<TillWaiterFloat>("till-waiter-float", {
    api,
    printerId: "bar",
    printerName: "Bar drawer",
    operatorName: "Ana Ruiz",
    intent: { floatId: "float", mode: "settle", opener: null },
  });
  const closed = vi.fn();
  el.addEventListener("waiter-float-dismiss", closed);
  await expect.element(page.getByText("€3.40")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Finish · float settled" }));
  await expect.element(page.getByText("Float settled. Short by €18.40.")).toBeVisible();
  expect(api.startWaiterFloatCount).toHaveBeenCalledExactlyOnceWith({
    printerId: "bar",
    floatId: "float",
    submissionId: expect.any(String),
  });
  expect(closed).not.toHaveBeenCalled();
  await userEvent.click(page.getByRole("button", { name: "Done", exact: true }));
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(api.finishWaiterFloat).toHaveBeenCalledOnce();
});

it("names the drawer when the settlement is refused at another till", async () => {
  setLocale("en-GB");
  await mountWidget<TillWaiterFloat>("till-waiter-float", {
    api: {
      withdrawWaiterFloat: vi.fn(),
      saveWaiterFloatCount: vi.fn(),
      finishWaiterFloat: vi.fn(),
      startWaiterFloatCount: vi.fn().mockRejectedValue({
        code: "waiter_float.settle_at_original_drawer",
        status: 409,
        printer: "Counter drawer",
      }),
    },
    printerId: "bar",
    printerName: "Bar drawer",
    operatorName: "Ana Ruiz",
    intent: { floatId: "float", mode: "settle", opener: null },
  });
  await expect
    .element(
      page.getByText("Finish this float at the drawer where you saved the count (Counter drawer)."),
      { timeout: 2500 },
    )
    .toBeVisible();
});

it("offers settlement and disables Add while a saved count awaits Finish", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    operatorName: "Ana Ruiz",
    waiterFloat: {
      api: { readWaiterFloat: vi.fn().mockResolvedValue({ float: { ...initial, canAdd: false } }) },
      session: 1,
      canMove: true,
    },
  });
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    '[data-test="more-menu"]',
  )!.show();
  await expect.element(page.getByRole("button", { name: "Add to float" })).toBeDisabled();
  await expect.element(page.getByRole("button", { name: "Settle", exact: true })).toBeEnabled();
});

it("keeps the Spanish settlement heading clear of Back at phone width", async () => {
  try {
    await pageAt(360, 844);
    setLocale("es-ES");
    const { el } = await mountWidget<TillWaiterFloat>("till-waiter-float", {
      api: {
        withdrawWaiterFloat: vi.fn(),
        saveWaiterFloatCount: vi.fn(),
        finishWaiterFloat: vi.fn(),
        startWaiterFloatCount: vi.fn().mockResolvedValue({ count: null, printerId: "bar" }),
      },
      printerId: "bar",
      printerName: "Main counter drawer",
      operatorName: "Ana Ruiz",
      intent: { floatId: "float", mode: "settle", opener: null },
    });
    const root = el.shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!;
    const back = root.querySelector(".back")!;
    const title = root.querySelector<HTMLElement>(".title")!;
    expect(title.textContent).toBe("Liquidar tu fondo de cambio");
    expect(getComputedStyle(title).textOverflow).toBe("ellipsis");
    expect(back.getBoundingClientRect().right).toBeLessThan(title.getBoundingClientRect().left);
    expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(360);
  } finally {
    await resetPage();
  }
});
