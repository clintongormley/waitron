import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  WIDE_FONT,
  amountScreen,
  expectAmountInView,
  expectBigCentredAmount,
  expectNoBrokenTileWords,
  expectOneKeypadColumn,
  expectRoomUnderKeys,
  shownAmount,
} from "../../test/amount-screen.js";
import type { TillWaiterFloat } from "./till-waiter-float.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  tokenColour,
} from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { TillShell } from "../widgets/till-shell.js";
import "../till-app.js";
import { deferred } from "../../test/clock-app.js";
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
      roles: [{ role: "cash_drawer", resolved: { id: "bar", name: "Bar" } }],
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
  const take = page.getByRole("button", { name: "Take a float", exact: true });
  expect(take.query()).toBeNull();
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await expect.element(take).toBeVisible();
  expect((take.element().getRootNode() as ShadowRoot).host.localName).toBe("wt-menu-row");
  await userEvent.click(take);

  const panel = el.shadowRoot!.querySelector<TillWaiterFloat>("till-waiter-float")!;
  await panel.updateComplete;
  const amount = panel.shadowRoot!.querySelector('wt-price-input[name="amount"]')!;
  expect(amount.shadowRoot!.querySelector("input")!.placeholder).toBe("100.00");
  const quick = panel.shadowRoot!.querySelector("wt-choice-tile")!;
  const belowAmount = quick.getBoundingClientRect().top - amount.getBoundingClientRect().bottom;
  expect(belowAmount).toBeGreaterThan(0);
  expect(belowAmount).toBeLessThan(16);
  const pad = panel.shadowRoot!.querySelector("till-numeric-pad")!;
  expect(pad.getBoundingClientRect().top).toBeGreaterThan(quick.getBoundingClientRect().bottom);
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

it("keeps the float read across Cash and drops the previous session’s result", async () => {
  setLocale("en-GB");
  const old = deferred<{ float: typeof initial }>();
  const current = deferred<{ float: null }>();
  const readWaiterFloat = vi
    .fn()
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(current.promise);
  const api = { readWaiterFloat };
  const { el } = await mountWidget<TillShell>("till-shell", {
    canCloseDrawer: true,
    waiterFloat: { api, session: 1, canMove: true },
  });
  const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    "wt-row-actions.floor-menu",
  )!;
  menu.show();
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  menu
    .querySelector("[data-floor-layer-back]")!
    .dispatchEvent(
      new CustomEvent("wt-row-actions-toggle", { bubbles: true, detail: { open: false } }),
    );
  expect(readWaiterFloat.mock.calls[0]![0].signal.aborted).toBe(false);
  el.waiterFloat = { api, session: 2, canMove: true };
  await el.updateComplete;
  expect(readWaiterFloat.mock.calls[0]![0].signal.aborted).toBe(true);
  current.resolve({ float: null });
  const take = page.getByRole("button", { name: "Take a float" });
  await expect.element(take).toBeVisible();
  old.resolve({ float: initial });
  await old.promise;
  el.requestUpdate();
  await el.updateComplete;
  await expect.element(take).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  expect(readWaiterFloat).toHaveBeenCalledTimes(2);
  expect(page.getByText("Your float", { exact: true }).query()).toBeNull();
  menu.hide();
  expect(readWaiterFloat.mock.calls[1]![0].signal.aborted).toBe(true);
  readWaiterFloat.mockReturnValueOnce(deferred().promise);
  menu.show();
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Cash in or out" })).toBeVisible();
  expect(take.query()).toBeNull();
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
    printerName: "Bar",
    operatorName: "Ana Ruiz",
    intent: { floatId: "float", mode: "settle", opener: null },
  });
  const closed = vi.fn();
  el.addEventListener("waiter-float-dismiss", closed);
  await expect.element(page.getByText("The cash you hold", { exact: true })).toBeVisible();
  expect(el.shadowRoot!.textContent).not.toContain("€203.40");
  await expect
    .element(
      page.getByText("The drawer opens by itself. If it stays shut, use the key.", {
        exact: false,
      }),
    )
    .toBeVisible();
  expect(el.shadowRoot!.textContent).not.toContain(
    "Waitron shows what it expected after you save.",
  );
  expect(el.shadowRoot!.querySelector("[data-float-focus]")!.hasAttribute("aria-describedby")).toBe(
    false,
  );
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
    printerName: "Bar",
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
        printer: "Counter",
      }),
    },
    printerId: "bar",
    printerName: "Bar",
    operatorName: "Ana Ruiz",
    intent: { floatId: "float", mode: "settle", opener: null },
  });
  await expect
    .element(
      page.getByText(
        "This float can only be settled at the drawer where you saved the count (Counter).",
      ),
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
      printerName: "Main counter",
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

function floatApi(overrides: Record<string, unknown> = {}) {
  return {
    withdrawWaiterFloat: vi.fn(),
    startWaiterFloatCount: vi.fn().mockResolvedValue({ count: null, printerId: "bar" }),
    saveWaiterFloatCount: vi.fn(),
    finishWaiterFloat: vi.fn(),
    ...overrides,
  };
}

function mountFloat(
  api: ReturnType<typeof floatApi>,
  mode: "withdraw" | "settle",
  floatId: string | null = null,
  printerName = "Bar",
) {
  return mountWidget<TillWaiterFloat>("till-waiter-float", {
    api,
    printerId: "bar",
    printerName,
    operatorName: "Ana Ruiz",
    intent:
      mode === "settle"
        ? { floatId: "float", mode, opener: null }
        : { floatId, mode, opener: null },
  });
}

it("goes back to the floor from the top bar without taking a float", async () => {
  setLocale("en-GB");
  const api = floatApi();
  const { el } = await mountFloat(api, "withdraw");
  const closed = vi.fn();
  el.addEventListener("waiter-float-dismiss", closed);
  await expect.element(page.getByText("From", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Bar drawer", { exact: true })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Tables" }));
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(api.withdrawWaiterFloat).not.toHaveBeenCalled();
});

it("sends nothing when staff enter a zero amount and press Enter", async () => {
  setLocale("en-GB");
  const api = floatApi();
  const { el } = await mountFloat(api, "withdraw");
  await userEvent.keyboard("0");
  const take = page.getByRole("button", { name: /^Take €0\.00/ });
  await expect.element(take).toBeEnabled();
  await userEvent.keyboard("{Enter}");
  await expect.element(take).toBeDisabled();
  await el.updateComplete;
  expect(api.withdrawWaiterFloat).not.toHaveBeenCalled();
});

it("locks the amount while a withdrawal is sent and resends the same submission after a refusal", async () => {
  setLocale("en-GB");
  let refuse!: (error: unknown) => void;
  const api = floatApi({
    withdrawWaiterFloat: vi
      .fn()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = reject)))
      .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
      .mockResolvedValueOnce({ floatId: "float", printerId: "bar" }),
  });
  const { el } = await mountFloat(api, "withdraw");
  const closed = vi.fn();
  el.addEventListener("waiter-float-dismiss", closed);
  const tiles = () => [...el.shadowRoot!.querySelectorAll("wt-choice-tile")];
  await userEvent.click(page.getByRole("button", { name: "€50" }));
  expect(tiles().map((tile) => tile.selected)).toEqual([true, false, false]);
  await userEvent.click(page.getByRole("button", { name: /^Take €50\.00/ }));
  await vi.waitFor(() => expect(tiles().every((tile) => tile.disabled)).toBe(true));
  expect(el.shadowRoot!.querySelector("wt-top-bar")!.backDisabled).toBe(true);
  expect(el.shadowRoot!.querySelector("till-numeric-pad")!.disabled).toBe(true);
  refuse(new Error("offline"));
  await expect
    .element(page.getByText("Request unsuccessful, please try again.", { exact: true }))
    .toBeVisible();
  expect(tiles().some((tile) => tile.disabled)).toBe(false);

  await userEvent.click(page.getByRole("button", { name: /^Take €50\.00/ }));
  await expect.element(page.getByRole("button", { name: "Log out" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /^Take €50\.00/ }));
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
  const sent = api.withdrawWaiterFloat.mock.calls.map(([body]) => body);
  expect(sent).toEqual([
    { printerId: "bar", floatId: null, amount: "50.00", submissionId: expect.any(String) },
    sent[0],
    sent[0],
  ]);
});

it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "says only that the request failed when the cause is unknown, in %s",
  async (locale) => {
    setLocale(locale);
    const { el } = await mountFloat(
      floatApi({ withdrawWaiterFloat: vi.fn().mockRejectedValue(new Error("offline")) }),
      "withdraw",
    );
    await userEvent.click(el.shadowRoot!.querySelector("wt-choice-tile")!);
    await userEvent.click(el.shadowRoot!.querySelector("[data-float-save]")!);
    await expect
      .element(page.getByText(t("first_read.failed", locale), { exact: true }))
      .toBeVisible();
  },
);

it("says the drawer is opening while the count starts, and offers Retry when it fails", async () => {
  setLocale("en-GB");
  let fail!: (error: unknown) => void;
  const api = floatApi({
    startWaiterFloatCount: vi
      .fn()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)))
      .mockResolvedValueOnce({ count: null, printerId: "bar" }),
  });
  await mountFloat(api, "settle");
  await expect.element(page.getByRole("status")).toMatchTextContent("Opening the drawer…");
  fail({ code: "drawer.assignment_changed", status: 409 });
  await expect.element(page.getByText("The drawer changed.", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("status")).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "Retry read" }));
  await expect.element(page.getByText("The cash you hold", { exact: true })).toBeVisible();
  const [first, second] = api.startWaiterFloatCount.mock.calls.map(([body]) => body);
  expect(second).toEqual(first);
});

it.each([
  ["0.00", "Float settled. The count matched."],
  ["2.00", "Float settled. Over by €2.00."],
])("tells staff the saved result when Finish records %s", async (difference, note) => {
  setLocale("en-GB");
  const api = floatApi({
    startWaiterFloatCount: vi
      .fn()
      .mockResolvedValue({ count, summary: initial, printerId: "bar", timeZone: "UTC" }),
    finishWaiterFloat: vi.fn().mockResolvedValue({ ...count, difference, printerId: "bar" }),
  });
  await mountFloat(api, "settle");
  await userEvent.click(page.getByRole("button", { name: "Finish · float settled" }));
  await expect.element(page.getByText(note)).toBeVisible();
});

it("replaces a quick withdrawal amount on the first physical key in the field", async () => {
  setLocale("es-ES");
  const api = floatApi();
  const { el } = await mountFloat(api, "withdraw");
  const field = el.shadowRoot!.querySelector("wt-price-input")!;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.click(input);
  await userEvent.keyboard("1,5{Enter}");
  expect(api.withdrawWaiterFloat).toHaveBeenCalledWith(expect.objectContaining({ amount: "1.50" }));
});

it("keeps a typed amount to cents and shows nothing to take once it is cleared", async () => {
  setLocale("en-GB");
  const api = floatApi();
  const { el } = await mountFloat(api, "withdraw", "float");
  expect(el.shadowRoot!.querySelector("wt-top-bar")!.heading).toBe("Add to float");
  const amount = () =>
    el
      .shadowRoot!.querySelector('wt-price-input[name="amount"]')!
      .shadowRoot!.querySelector("input")!.value;
  await userEvent.keyboard("5.123");
  await vi.waitFor(() => expect(amount()).toBe("5.12"));
  await expect.element(page.getByRole("button", { name: /^Take €5\.12/ })).toBeEnabled();
  expect(el.shadowRoot!.querySelector("till-numeric-pad")!.value).toBe("5.12");
  await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}");
  const take = page.getByRole("button", { name: /^Take €0\.00/ });
  await expect.element(take).toBeEnabled();
  await userEvent.click(take);
  await expect.element(take).toBeDisabled();
  expect(amount()).toBe("");
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(api.withdrawWaiterFloat).not.toHaveBeenCalled();
});

it("offers Log out when the signed-in person may not take a float", async () => {
  setLocale("en-GB");
  const api = floatApi({
    withdrawWaiterFloat: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
  });
  const { el } = await mountFloat(api, "withdraw");
  const logout = vi.fn();
  el.addEventListener("logout", logout);
  await userEvent.keyboard("{Enter}");
  await userEvent.click(page.getByRole("button", { name: "Log out" }));
  expect(logout).toHaveBeenCalledOnce();
});

it.each([
  ["0.00", "No difference", ""],
  ["1.50", "Over by", "€1.50"],
])("shows a count that differs by %s as %s", async (difference, label, shown) => {
  setLocale("en-GB");
  const saved = {
    count: { ...count, difference },
    summary: initial,
    printerId: "bar",
    timeZone: "UTC",
  };
  const { el } = await mountFloat(
    floatApi({ startWaiterFloatCount: vi.fn().mockResolvedValue(saved) }),
    "settle",
  );
  await expect.element(page.getByText(label, { exact: true })).toBeVisible();
  const row = page.getByText(label, { exact: true }).element().closest("div")!;
  expect(row.className).toBe("");
  expect(row.querySelector("dd")!.textContent).toBe(shown);
  expect(el.shadowRoot!.querySelector(".short")).toBeNull();
});

const typing = [
  ["Take a float", "withdraw", "Amount", [".quick"]],
  ["Settle", "settle", "The cash you hold", []],
] as const;

async function mountTyping(mode: "withdraw" | "settle") {
  const { el } = await mountFloat(floatApi(), mode);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-price-input")).toBeTruthy());
  return el;
}

it.each(
  [
    [390, 844],
    [1024, 768],
  ].flatMap(([width, height]) =>
    typing.map(([screen, ...rest]) => [width!, height!, screen, ...rest] as const),
  ),
)(
  "at %i × %i draws %s's amount big and centred in one column with the keypad at the foot",
  async (width, height, _screen, mode, label, under) => {
    try {
      await pageAt(width, height);
      setLocale("en-GB");
      const el = await mountTyping(mode);
      await expectBigCentredAmount(el, label, [...under]);
      await expectOneKeypadColumn(el, [...under]);
    } finally {
      await resetPage();
    }
  },
);

it.each([
  ["en-GB", "€100.00", "€0.00"],
  ["es-ES", "100,00€", "0,00€"],
])(
  "draws a chosen quick amount in the text colour and an empty amount as a grey zero in %s",
  async (locale, chosen, zero) => {
    setLocale(locale);
    const el = await mountTyping("withdraw");
    const text = tokenColour(el.shadowRoot!, "--wt-color-text");
    const muted = tokenColour(el.shadowRoot!, "--wt-color-text-muted");
    expect(text).not.toBe(muted);
    expect(await shownAmount(el)).toEqual({ text: chosen, colour: text });
    await userEvent.keyboard("5{Backspace}");
    await vi.waitFor(async () =>
      expect(await shownAmount(el)).toEqual({ text: zero, colour: muted }),
    );
  },
);

it("shows a settlement's empty count as a grey zero without an explanation", async () => {
  setLocale("en-GB");
  const el = await mountTyping("settle");
  const muted = tokenColour(el.shadowRoot!, "--wt-color-text-muted");
  expect(await shownAmount(el)).toEqual({ text: "€0.00", colour: muted });
  expect(el.shadowRoot!.querySelector("#float-hint")).toBeNull();
  const save =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-float-save]")!;
  await userEvent.click(save);
  const field = el.shadowRoot!.querySelector("wt-price-input")!;
  expect(field.error).toBe(EMPTY_REQUIRED);
  expect(field.required).toBe(true);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(field);
  expect(save.disabled).toBe(true);
});

/** A settlement whose count is already saved, on its result. */
const savedFloatApi = () =>
  floatApi({
    startWaiterFloatCount: vi
      .fn()
      .mockResolvedValue({ count, summary: initial, printerId: "bar", timeZone: "UTC" }),
  });

async function returnNote(el: HTMLElement) {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(".result")).toBeTruthy());
  return el.shadowRoot!.querySelector(".note")!.textContent!.trim();
}

it("names the drawer in English as Cash in or out does", async () => {
  setLocale("en-GB");
  const from = (await mountTyping("withdraw")).shadowRoot!.querySelector(".from-drawer")!;
  expect(from.textContent).toBe("Bar drawer");
  cleanupWidgets();
  const el = await mountTyping("settle");
  expect(el.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe(
    "Ana Ruiz · Bar drawer · step 1 of 2",
  );
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "says the drawer's name once wherever a float shows it, in %s",
  async (locale) => {
    setLocale(locale);
    const name = t("drawer_entry.printer").replace("{printer}", "Bar");
    const drawer = name.replace(/ ?\b(de )?Bar ?/, "").toLowerCase();
    expect(drawer).toMatch(/^\p{L}+$/u);
    const from = (await mountTyping("withdraw")).shadowRoot!.querySelector(".from-drawer")!;
    expect(from.textContent).toBe(name);
    cleanupWidgets();
    const el = await mountTyping("settle");
    expect(el.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe(
      `Ana Ruiz · ${name} · ${t("drawer_close.step_one")}`,
    );
    cleanupWidgets();
    const note = await returnNote((await mountFloat(savedFloatApi(), "settle")).el);
    expect(note).toContain("Bar");
    expect(note).not.toContain("{");
    expect(note.toLowerCase().split(drawer)).toHaveLength(2);
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "Settle leaves no gap for the drawer's name when the till has none, in %s",
  async (locale) => {
    setLocale(locale);
    const { el } = await mountFloat(savedFloatApi(), "settle", null, "");
    const note = await returnNote(el);
    if (locale === "en-GB") expect(note).toContain("€200.00 goes into the drawer. ");
    expect(note).not.toMatch(/[«»{}]| [ .]/);
    cleanupWidgets();
    const { el: counting } = await mountFloat(floatApi(), "settle", null, "");
    await vi.waitFor(() =>
      expect(counting.shadowRoot!.querySelector("wt-price-input")).toBeTruthy(),
    );
    expect(counting.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe(
      `Ana Ruiz · ${t("drawer_close.step_one")}`,
    );
  },
);

it.each(
  typing.flatMap(([screen, mode]) =>
    [
      [740, 360],
      [667, 375],
      [568, 320],
    ].flatMap(([width, height]) =>
      [
        ["en-GB", "2412.30"],
        ["es-ES", "2412,30"],
        ["gl-ES", "2412,30"],
      ].map(([locale, shown]) => [screen, width!, height!, locale!, shown!, mode] as const),
    ),
  ),
)(
  "%s at %i × %i in %s keeps the amount's label and the whole of %s in view in a wide font, clear of the words and the keypad",
  async (_screen, width, height, locale, shown, mode) => {
    try {
      await pageAt(width, height);
      setLocale(locale);
      const el = await mountTyping(mode);
      el.style.setProperty("--wt-font-family", WIDE_FONT);
      await userEvent.keyboard("2412.30");
      await expectAmountInView(el, shown, { allKeys: width > 568 });
      if (mode !== "withdraw") return;
      expectNoBrokenTileWords(el);
      if (width === 568) return;
      const { footTop } = await amountScreen(el);
      const quick = el.shadowRoot!.querySelector(".quick")!.getBoundingClientRect();
      expect(quick.bottom).toBeLessThanOrEqual(footTop);
    } finally {
      await resetPage();
    }
  },
);

it.each([1024, 700, 390])(
  "at %i px centres the foot's action at the chooser dialog's width less its sides, never closer than space-4 to the edge",
  async (width) => {
    try {
      await pageAt(width, 768);
      setLocale("en-GB");
      const { el } = await mountFloat(floatApi(), "withdraw");
      const bar = el.shadowRoot!.querySelector("wt-foot-button-bar")!;
      await vi.waitFor(() => expect(bar.querySelector("[data-float-save]")).toBeTruthy());
      const foot = bar.getBoundingClientRect();
      const save = bar.querySelector("[data-float-save]")!.getBoundingClientRect();
      expect(save.width).toBe(Math.min(640, foot.width) - 32);
      expect(save.left - foot.left).toBe(foot.right - save.right);
    } finally {
      await resetPage();
    }
  },
);

it("at 568 × 320, scrolled to its end, leaves room between the last keypad row and the foot", async () => {
  try {
    await pageAt(568, 320);
    setLocale("en-GB");
    await expectRoomUnderKeys(await mountTyping("withdraw"), { figure: false });
  } finally {
    await resetPage();
  }
});

it("at 667 × 375, a refused float leaves the amount in view and the last key a scroll away", async () => {
  try {
    await pageAt(667, 375);
    setLocale("en-GB");
    const { el } = await mountFloat(
      floatApi({ withdrawWaiterFloat: vi.fn().mockRejectedValue(new Error("offline")) }),
      "withdraw",
    );
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-price-input")).toBeTruthy());
    await userEvent.keyboard("50.00");
    await userEvent.click(page.getByRole("button", { name: /^Take €50\.00/ }));
    await expect.element(page.getByText(t("drawer_close.failed"), { exact: true })).toBeVisible();
    expect(
      el.shadowRoot!.querySelector('wt-foot-button-bar > .form-message[slot="message"]'),
    ).not.toBeNull();
    await expectAmountInView(el, "50.00", { allKeys: false });
  } finally {
    await resetPage();
  }
});

it("on a counter screen wraps the settlement's note into even lines", async () => {
  try {
    await pageAt(1024, 768);
    setLocale("en-GB");
    const el = await mountTyping("settle");
    const words = document.createRange();
    words.selectNodeContents(el.shadowRoot!.querySelector(".note")!);
    const lines = [...words.getClientRects()].filter((line) => line.width > 0);
    expect(lines.length).toBeGreaterThan(1);
    const widths = lines.map((line) => line.width);
    expect(Math.min(...widths)).toBeGreaterThan(Math.max(...widths) / 2);
  } finally {
    await resetPage();
  }
});
