import { EMPTY_REQUIRED } from "@waitron/ui";
import { inputContentBox } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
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
import { deferred } from "../../test/clock-app.js";
import { mountEquipmentApp, signIn } from "../../test/equipment-app.js";
import { TillApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  tokenColour,
  usePhoneFont,
} from "../widgets/test-helpers.js";

const previousLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

const action = (dialog: HTMLElement, name: string) =>
  dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-cash-action=${name}]`,
  )!;

const amountField = (dialog: HTMLElement) =>
  dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    'wt-price-input[name="amount"]',
  )!;

function input(dialog: HTMLElement, name: string) {
  return dialog.shadowRoot!.querySelector(`[name=${name}]`)!.shadowRoot!.querySelector("input")!;
}

async function choose(dialog: HTMLElement, direction: number) {
  const choice = dialog.shadowRoot!.querySelectorAll("wt-choice-tile")[direction]!;
  await userEvent.click(choice.shadowRoot!.querySelector("button")!);
}

async function enterAmount(dialog: HTMLElement, amount: string) {
  const pad = dialog.shadowRoot!.querySelector("till-numeric-pad")!;
  for (const key of amount) {
    await userEvent.click(pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!);
  }
}

it.each(["phone", "wide"])(
  "Spanish zero and 2412,30 fit beside € at 667 × 375 at 200 percent in the %s font",
  async (font) => {
    const root = document.documentElement.style;
    const previous = root.fontSize;
    try {
      await pageAt(667, 375);
      root.fontSize = "32px";
      if (font === "phone") await usePhoneFont();
      setLocale("es-ES");
      const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>(
        "till-drawer-cash",
        { printerId: "bar" },
      );
      await choose(el, 1);
      if (font === "wide") el.style.setProperty("--wt-font-family", WIDE_FONT);
      const { typed, field } = await amountScreen(el);
      const sign = field.shadowRoot!.querySelector('[part="currency"]')!;
      await document.fonts.ready;
      const context = document.createElement("canvas").getContext("2d")!;
      const box = field.shadowRoot!.querySelector('[part="field"]')!;
      const height = box.getBoundingClientRect().height;
      const size = getComputedStyle(typed).fontSize;
      for (const expected of ["0,00", "2412,30", "123456789012,30"]) {
        if (expected !== "0,00") {
          typed.select();
          await userEvent.keyboard(expected.replace(",", "."));
        }
        expect(typed.value || typed.placeholder).toBe(expected);
        expect(box.getBoundingClientRect().height).toBe(height);
        if (expected === "2412,30") expect(getComputedStyle(typed).fontSize).toBe(size);
        await vi.waitFor(() => {
          const style = getComputedStyle(typed);
          context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const content = inputContentBox(typed);
          const right = content.left + context.measureText(expected).width;
          const box = sign.getBoundingClientRect();
          expect(right).toBeLessThanOrEqual(content.right + 1);
          expect(right).toBeLessThanOrEqual(box.left + 1);
          expect(box.right).toBeLessThanOrEqual(field.getBoundingClientRect().right);
          expect(box.width).toBeGreaterThan(0);
          expect(getComputedStyle(sign).fontSize).toBe(getComputedStyle(typed).fontSize);
        });
      }
    } finally {
      root.fontSize = previous;
      await resetPage();
    }
  },
);

it.each([
  [390, 844, "en-GB", 200],
  [360, 780, "gl-ES", 130],
  [568, 320, "es-ES", 200],
  [640, 360, "gl-ES", 130],
  [667, 375, "es-ES", 130],
  [667, 375, "es-ES", 200],
  [667, 375, "en-GB", 130],
  [667, 375, "en-GB", 200],
] as const)(
  "keeps words clear of the tick at %ix%i %s %i%%",
  async (width, height, locale, scale) => {
    const root = document.documentElement.style;
    const previous = root.fontSize;
    try {
      await pageAt(width, height, scale === 200 ? 100 : scale);
      if (scale === 200) root.fontSize = "32px";
      setLocale(locale);
      const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>(
        "till-drawer-cash",
        { printerId: "bar" },
      );
      await document.fonts.ready;
      expectNoBrokenTileWords(el);
      const tiles = el.shadowRoot!.querySelectorAll("wt-choice-tile");
      expect(tiles[0]!.offsetWidth).toBe(tiles[1]!.offsetWidth);
      for (const tile of tiles) {
        const range = document.createRange();
        range.selectNodeContents(tile.shadowRoot!.querySelector("[part=label]")!);
        const tick = tile.shadowRoot!.querySelector("[part=check]")!.getBoundingClientRect();
        expect(range.getBoundingClientRect().right).toBeLessThan(tick.left);
      }
    } finally {
      root.fontSize = previous;
      await resetPage();
    }
  },
);

it.each([
  ["wide", true],
  ["narrow", false],
])(
  "records cash out with one action on signed-in Spanish POS (%s layout, opens drawer: %s)",
  async (presentation, opensDrawer) => {
    const openDrawer = vi.fn();
    const bodies: unknown[] = [];
    const api = new TillApi("", async (url, init) => {
      expect(String(url)).toBe("/api/drawer/entries");
      expect(init?.method).toBe("POST");
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({ id: "entry", printerId: "bar" });
    });
    const { el } = await mountEquipmentApp(
      {
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            {
              role: "cash_drawer",
              selection: "default",
              chosenId: null,
              resolved: { id: "bar", name: "Bar", available: opensDrawer },
              chosen: null,
              default: {
                id: "bar",
                name: "Bar",
                available: opensDrawer,
                portable: false,
                busy: false,
                heldBy: null,
              },
              choices: [],
            },
          ],
          drawerPrinterId: "bar",
          opensDrawer,
        }),
        openDrawer,
        saveDrawerEntry: api.saveDrawerEntry.bind(api),
      },
      undefined,
      presentation === "narrow",
    );
    await signIn(el, "es-ES");
    const menu = () =>
      el
        .shadowRoot!.querySelector("till-shell")
        ?.shadowRoot?.querySelector("[data-test=more-menu]");
    await page.getByRole("button", { name: es["shell.more"], exact: true }).click();
    await page.getByRole("button", { name: es["find_page.cash"], exact: true }).click();
    const cash = await vi.waitFor(() => {
      const row = menu()?.querySelector<HTMLElement>(".drawer-cash");
      expect(row).toBeTruthy();
      return row!;
    });
    await userEvent.click(cash);
    const dialog = el.shadowRoot!.querySelector("till-drawer-cash")!;
    const bar = dialog.shadowRoot!.querySelector("wt-top-bar")!;
    expect(bar.backLabel).toBe(es["tab.floor"]);
    expect(bar.subtitle).toBe(es["drawer_entry.printer"].replace("{printer}", "Bar"));
    if (!opensDrawer) expect(dialog.shadowRoot!.textContent).toContain(es["drawer_close.use_key"]);
    await choose(dialog, 1);
    for (const tile of dialog.shadowRoot!.querySelectorAll("wt-choice-tile")) {
      const text = document.createRange();
      text.selectNodeContents(tile.shadowRoot!.querySelector('[part="label"]')!);
      const labelBox = text.getBoundingClientRect();
      const tileBox = tile.getBoundingClientRect();
      expect(
        Math.abs(labelBox.left + labelBox.width / 2 - tileBox.left - tileBox.width / 2),
      ).toBeLessThan(1);
    }
    const firstPadKey = dialog
      .shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector("[data-key]");
    expect(firstPadKey?.textContent?.trim()).toBe("1");
    const field = amountField(dialog).getBoundingClientRect();
    const pad = dialog.shadowRoot!.querySelector("till-numeric-pad")!.getBoundingClientRect();
    const why = dialog.shadowRoot!.querySelector("[name=reason]")!.getBoundingClientRect();
    expect(why.top - field.bottom).toBeGreaterThanOrEqual(0);
    expect(why.top - field.bottom).toBeLessThan(16);
    expect(pad.top).toBeGreaterThanOrEqual(why.bottom);
    await enterAmount(dialog, "12.50");
    await userEvent.fill(input(dialog, "reason"), "Paid supplier");
    const reasonLabel = input(dialog, "reason").getRootNode() as ShadowRoot;
    expect(reasonLabel.querySelector("label")?.textContent ?? "").toContain(
      es["drawer_entry.reason"],
    );
    expect(reasonLabel.querySelector("[data-required]")?.checkVisibility()).toBe(true);
    const saveLabel = action(dialog, "save").textContent!;
    expect(saveLabel).toContain("12,50");
    expect(saveLabel.includes(es["drawer_entry.opens_drawer"])).toBe(opensDrawer);
    await userEvent.click(action(dialog, "save"));
    await expect.poll(() => el.shadowRoot!.querySelector("till-drawer-cash")).toBeNull();
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-drawer-key-toast]")
            ?.open,
      )
      .toBe(true);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-drawer-key-toast]")
        ?.message,
    ).toBe(opensDrawer ? es["drawer_close.key_if_needed"] : es["drawer_close.use_key"]);
    expect(bodies).toEqual([
      {
        printerId: "bar",
        submissionId: expect.any(String),
        kind: "cash_out",
        amount: "12.50",
        reason: "Paid supplier",
      },
    ]);
    expect(openDrawer).not.toHaveBeenCalled();
  },
);

it("marks the reason after an invalid Save and uses the same submission on a retry", async () => {
  setLocale("en-GB");
  const pending = deferred<{ id: string; printerId: string }>();
  const saveDrawerEntry = vi
    .fn()
    .mockRejectedValueOnce(new Error("network"))
    .mockReturnValueOnce(pending.promise);
  const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>("till-drawer-cash", {
    api: { saveDrawerEntry },
    printerId: "bar",
  });
  expect(action(el, "save").disabled).toBe(true);
  await choose(el, 0);
  await enterAmount(el, "4.20");
  expect(action(el, "save").disabled).toBe(false);
  await userEvent.click(action(el, "save"));
  const reason =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=reason]")!;
  await expect.poll(() => reason.error).toBe(EMPTY_REQUIRED);
  expect(input(el, "reason")).toBe(reason.shadowRoot!.activeElement);
  expect(action(el, "save").disabled).toBe(true);
  expect(saveDrawerEntry).not.toHaveBeenCalled();
  const reportedSaved = vi.fn();
  el.addEventListener("drawer-cash-saved", reportedSaved);
  await userEvent.fill(input(el, "reason"), "Change");
  await userEvent.click(action(el, "save"));
  await expect
    .poll(() => el.shadowRoot!.querySelector(".form-message")?.textContent?.trim())
    .toBe("Request unsuccessful, please try again.");
  expect(action(el, "save").disabled).toBe(false);
  expect(reportedSaved).not.toHaveBeenCalled();
  const closed = new Promise<Event>((resolve) =>
    el.addEventListener("drawer-cash-dismiss", resolve, { once: true }),
  );
  await userEvent.click(action(el, "save"));
  expect(action(el, "save").loading).toBe(true);
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  const keys = [...pad.shadowRoot!.querySelectorAll("wt-button")];
  expect(keys.filter((key) => key.disabled)).toHaveLength(keys.length);
  pending.resolve({ id: "entry", printerId: "bar" });
  expect(await closed).toBeInstanceOf(CustomEvent);
  expect(saveDrawerEntry.mock.calls).toEqual([
    [
      {
        printerId: "bar",
        submissionId: expect.any(String),
        kind: "cash_in",
        amount: "4.20",
        reason: "Change",
      },
    ],
    [saveDrawerEntry.mock.calls[0]![0]],
  ]);
});

async function mountFilled(saveDrawerEntry: TillApi["saveDrawerEntry"]) {
  setLocale("en-GB");
  const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>("till-drawer-cash", {
    api: { saveDrawerEntry },
    printerId: "bar",
  });
  await choose(el, 1);
  await enterAmount(el, "3");
  await userEvent.fill(input(el, "reason"), "Float");
  return el;
}

const feedback = (el: HTMLElement) =>
  el.shadowRoot!.querySelector(".form-message")?.textContent?.trim() ?? "";
const logout = (el: HTMLElement) =>
  [...el.shadowRoot!.querySelectorAll("wt-foot-button-bar wt-button")].find(
    (button) => button.textContent?.trim() === en["action.logout"],
  ) as HTMLElement | undefined;

it.each(["12.501", ""])("holds drawer Save for invalid amount %s", async (value) => {
  const saveDrawerEntry = vi.fn<TillApi["saveDrawerEntry"]>().mockResolvedValue({
    id: "entry",
    printerId: "bar",
  });
  await pageAt(360, 640);
  onTestFinished(resetPage);
  const el = await mountFilled(saveDrawerEntry);
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  const key = pad.shadowRoot!.querySelector('[data-key="1"]')!;
  const before = key.getBoundingClientRect().top;
  const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    'wt-price-input[name="amount"]',
  );
  expect(field).not.toBeNull();
  const native = field!.shadowRoot!.querySelector("input")!;
  await userEvent.fill(native, value);
  await userEvent.click(action(el, "save"));
  expect(getComputedStyle(el.shadowRoot!.querySelector("[data-amount-entry-label]")!).color).toBe(
    tokenColour(el.shadowRoot!, "--wt-color-danger"),
  );
  expect(field!.error).toBe(value ? en["amount.invalid"] : EMPTY_REQUIRED);
  expect(key.getBoundingClientRect().top).toBe(before);
  expect(action(el, "save").disabled).toBe(true);
  await userEvent.fill(native, "12.50");
  expect(key.getBoundingClientRect().top).toBe(before);
  expect(action(el, "save").disabled).toBe(false);
});

it("shows the server's amount refusal under the amount, not as a request failure", async () => {
  const saveDrawerEntry = vi
    .fn<TillApi["saveDrawerEntry"]>()
    .mockRejectedValue({ code: "drawer.entry_invalid_field", field: "amount" });
  const el = await mountFilled(saveDrawerEntry);
  await userEvent.click(action(el, "save"));
  await expect.poll(() => amountField(el).error).toBe(en["amount.invalid"]);
  expect(action(el, "save").disabled).toBe(false);
  expect(input(el, "amount").getAttribute("aria-invalid")).toBe("true");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=reason]")!.error,
  ).toBe("");
  expect(feedback(el)).toBe("");
});

it("shows the server's reason refusal on the reason field", async () => {
  const saveDrawerEntry = vi
    .fn<TillApi["saveDrawerEntry"]>()
    .mockRejectedValue({ code: "drawer.entry_invalid_field", field: "reason" });
  const el = await mountFilled(saveDrawerEntry);
  await userEvent.click(action(el, "save"));
  const reason =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=reason]")!;
  await expect.poll(() => reason.error).toBe(en["drawer_entry.reason_error"]);
  expect(amountField(el).error).toBe("");
});

it.each([
  ["amount", "amount.invalid"],
  ["reason", "drawer_entry.reason_error"],
] as const)(
  "marks the %s field when the real client relays the server's refusal of it",
  async (field, message) => {
    const api = new TillApi("", async () =>
      Response.json(
        { error: { code: "drawer.entry_invalid_field", params: { field } } },
        { status: 400 },
      ),
    );
    const el = await mountFilled(api.saveDrawerEntry.bind(api));
    await userEvent.click(action(el, "save"));
    const reason =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=reason]")!;
    await expect
      .poll(() => (field === "amount" ? amountField(el).error : reason.error))
      .toBe(en[message]);
    expect(feedback(el)).toBe("");
  },
);

it.each([
  ["drawer.assignment_changed", "drawer_entry.reopen"],
  ["drawer.no_printer", "drawer_entry.reopen"],
  ["submission.id_reused", "drawer_entry.reused"],
  ["drawer.entry_invalid_field", "drawer_close.failed"],
] as const)(
  "explains a %s refusal naming neither field with %s and offers no Log out",
  async (code, message) => {
    const saveDrawerEntry = vi
      .fn<TillApi["saveDrawerEntry"]>()
      .mockRejectedValue({ code, field: "other" });
    const el = await mountFilled(saveDrawerEntry);
    await userEvent.click(action(el, "save"));
    await expect.poll(() => feedback(el)).toContain(en[message]);
    expect(logout(el)).toBeUndefined();
  },
);

it("offers Log out after a permission refusal, and drops it once a retry fails otherwise", async () => {
  const saveDrawerEntry = vi
    .fn<TillApi["saveDrawerEntry"]>()
    .mockRejectedValueOnce({ code: "authorization.not_permitted" })
    .mockRejectedValueOnce(new Error("network"));
  const el = await mountFilled(saveDrawerEntry);
  await userEvent.click(action(el, "save"));
  await expect.poll(() => feedback(el)).toContain(en["drawer_entry.permission"]);
  const loggedOut = vi.fn();
  document.addEventListener("logout", loggedOut);
  try {
    await userEvent.click(logout(el)!);
    expect(loggedOut).toHaveBeenCalledOnce();
  } finally {
    document.removeEventListener("logout", loggedOut);
  }
  await userEvent.click(action(el, "save"));
  await expect.poll(() => feedback(el)).toContain(en["drawer_close.failed"]);
  expect(logout(el)).toBeUndefined();
});

it.each<[string, (el: HTMLElement, round: number) => Promise<void>]>([
  ["reason", (el, round) => userEvent.fill(input(el, "reason"), `Float ${round}`)],
  ["amount", (el) => enterAmount(el, "0")],
  ["direction", (el, round) => choose(el, round)],
])(
  "clears a refusal when the %s changes, keeps Log out, and shows the next refusal",
  async (_field, change) => {
    const el = await mountFilled(
      vi
        .fn<TillApi["saveDrawerEntry"]>()
        .mockRejectedValueOnce(new Error("network"))
        .mockRejectedValueOnce({ code: "authorization.not_permitted" })
        .mockRejectedValueOnce(new Error("network")),
    );
    const refusedWith = async (message: string) => {
      await userEvent.click(action(el, "save"));
      await expect.poll(() => feedback(el)).toBe(message);
    };
    await refusedWith(en["drawer_close.failed"]);
    await change(el, 0);
    await expect.poll(() => feedback(el)).toBe("");
    await refusedWith(en["drawer_entry.permission"]);
    await change(el, 1);
    await expect.poll(() => feedback(el)).toBe("");
    expect(logout(el)).toBeDefined();
    await refusedWith(en["drawer_close.failed"]);
  },
);

it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "says only that the request failed when the cause is unknown, in %s",
  async (locale) => {
    const el = await mountFilled(
      vi.fn<TillApi["saveDrawerEntry"]>().mockRejectedValue(new Error("offline")),
    );
    setLocale(locale);
    await userEvent.click(action(el, "save"));
    await expect.poll(() => feedback(el)).toBe(t("first_read.failed", locale));
  },
);

it.each([{ code: "storage.disk_full" }, { code: "venue.time_zone_not_ready", reason: "missing" }])(
  "says why an entry was refused when the till has words for it: $code",
  async (refusal) => {
    const el = await mountFilled(vi.fn<TillApi["saveDrawerEntry"]>().mockRejectedValue(refusal));
    await userEvent.click(action(el, "save"));
    await expect
      .poll(() => feedback(el))
      .toBe(codeMessage(refusal.code, currentLocale(), { reason: refusal.reason }));
  },
);

it("at 667 × 375, a refused entry leaves the amount in view and the last key a scroll away", async () => {
  try {
    await pageAt(667, 375);
    const el = await mountFilled(
      vi.fn<TillApi["saveDrawerEntry"]>().mockRejectedValue(new Error("offline")),
    );
    await userEvent.click(action(el, "save"));
    await expect.poll(() => feedback(el)).toBe(en["drawer_close.failed"]);
    await expectAmountInView(el, "3.00", { allKeys: false });
  } finally {
    await resetPage();
  }
});

it.each([
  [390, 844, "Save alone"],
  [390, 844, "Log out and Save"],
  [667, 375, "Save alone"],
  [667, 375, "Log out and Save"],
  [1024, 768, "Save alone"],
  [1024, 768, "Log out and Save"],
])(
  "at %i × %i with %s, draws a refusal inside the foot, under its dividing line and 12 px above the first button",
  async (width, height, shown) => {
    const saveAlone = shown === "Save alone";
    try {
      await pageAt(width, height);
      const el = await mountFilled(
        vi
          .fn<TillApi["saveDrawerEntry"]>()
          .mockRejectedValue(
            saveAlone ? new Error("offline") : { code: "authorization.not_permitted" },
          ),
      );
      await userEvent.click(action(el, "save"));
      await expect.poll(() => feedback(el)).not.toBe("");
      const bar = el.shadowRoot!.querySelector("wt-foot-button-bar")!;
      const foot = bar.shadowRoot!.querySelector("footer")!.getBoundingClientRect();
      const line = bar.querySelector('.form-message[slot="message"]')!.getBoundingClientRect();
      const buttons = [...bar.querySelectorAll("wt-button")].map((button) =>
        button.getBoundingClientRect(),
      );
      expect(buttons).toHaveLength(saveAlone ? 1 : 2);
      expect(line.top).toBeGreaterThan(foot.top);
      expect(Math.min(...buttons.map((button) => button.top)) - line.bottom).toBeCloseTo(12);
      for (const button of buttons) {
        expect(line.left).toBeCloseTo(button.left);
        expect(button.width).toBeCloseTo(Math.min(640, foot.width) - 32);
        expect(button.left - foot.left).toBeCloseTo(foot.right - button.right);
      }
    } finally {
      await resetPage();
    }
  },
);

it("saves on Enter in the reason and on the keyboard's Enter at the pad", async () => {
  const saveDrawerEntry = vi
    .fn<TillApi["saveDrawerEntry"]>()
    .mockRejectedValue(new Error("network"));
  const el = await mountFilled(saveDrawerEntry);
  input(el, "reason").focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => saveDrawerEntry.mock.calls.length).toBe(1);
  await expect.poll(() => action(el, "save").loading).toBe(false);
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  await userEvent.click(pad.shadowRoot!.querySelector<HTMLElement>('[data-key="0"]')!);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => saveDrawerEntry.mock.calls.length).toBe(2);
  expect(saveDrawerEntry.mock.calls.map(([body]) => [body.kind, body.amount])).toEqual([
    ["cash_out", "3"],
    ["cash_out", "30"],
  ]);
});

it("ignores a third decimal place typed on the pad", async () => {
  const saveDrawerEntry = vi.fn<TillApi["saveDrawerEntry"]>().mockRejectedValue(new Error("no"));
  const el = await mountFilled(saveDrawerEntry);
  await enterAmount(el, ".255");
  expect(action(el, "save").textContent).toContain("3.25");
  await userEvent.click(action(el, "save"));
  await expect.poll(() => saveDrawerEntry.mock.calls[0]?.[0].amount).toBe("3.25");
});

it("dismisses an untouched form when Floor is pressed", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>("till-drawer-cash", {
    api: { saveDrawerEntry: vi.fn() },
    printerId: "bar",
  });
  const dismissed = vi.fn();
  el.addEventListener("drawer-cash-dismiss", dismissed);
  await page.getByRole("button", { name: en["tab.floor"], exact: true }).click();
  await expect.poll(() => dismissed.mock.calls.length).toBe(1);
});

it.each([
  [390, 844],
  [1024, 768],
])(
  "at %i × %i draws one big centred amount under Cash in and Cash out, then Why and the keypad at the foot, in one column",
  async (width, height) => {
    try {
      await pageAt(width, height);
      const el = await mountFilled(vi.fn());
      await expectBigCentredAmount(el, "Amount", ["[name=reason]"]);
      await expectOneKeypadColumn(el, ["[name=reason]"]);
      const form = el.shadowRoot!.querySelector("form")!;
      const why = form.querySelector("[name=reason]")!.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(form).rowGap);
      expect(why.top - amountField(el).getBoundingClientRect().bottom).toBeCloseTo(gap);
    } finally {
      await resetPage();
    }
  },
);

it.each([
  ["en-GB", "€0.00"],
  ["es-ES", "0,00€"],
])("shows an empty amount as a grey zero in %s", async (locale, zero) => {
  setLocale(locale);
  const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>("till-drawer-cash", {
    api: { saveDrawerEntry: vi.fn() },
    printerId: "bar",
  });
  expect(await shownAmount(el)).toEqual({
    text: zero,
    colour: tokenColour(el.shadowRoot!, "--wt-color-text-muted"),
  });
});

it.each(
  [
    [740, 360],
    [667, 375],
    [568, 320],
  ].flatMap(([width, height]) =>
    [
      ["en-GB", "2412.30"],
      ["es-ES", "2412,30"],
      ["gl-ES", "2412,30"],
    ].map(([locale, shown]) => [width!, height!, locale!, shown!] as const),
  ),
)(
  "at %i × %i in %s, keeps the amount's label and the whole of %s in view in a wide font, clear of the words and the keypad",
  async (width, height, locale, shown) => {
    try {
      await pageAt(width, height);
      setLocale(locale);
      const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>(
        "till-drawer-cash",
        { api: { saveDrawerEntry: vi.fn() }, printerId: "bar" },
      );
      el.style.setProperty("--wt-font-family", WIDE_FONT);
      await choose(el, 1);
      await userEvent.keyboard("2412.30");
      await expectAmountInView(el, shown, { allKeys: width > 568 });
      expectNoBrokenTileWords(el);
      if (width === 568) return;
      const { footTop } = await amountScreen(el);
      for (const part of ["wt-choice-tile:last-child", "[name=reason]"]) {
        const box = el.shadowRoot!.querySelector(part)!.getBoundingClientRect();
        expect(box.bottom, part).toBeLessThanOrEqual(footTop);
      }
    } finally {
      await resetPage();
    }
  },
);

it("at 568 × 320, scrolled to its end, leaves room between the last keypad row and the foot", async () => {
  try {
    await pageAt(568, 320);
    setLocale("en-GB");
    const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>(
      "till-drawer-cash",
      { api: { saveDrawerEntry: vi.fn() }, printerId: "bar", opensDrawer: true },
    );
    await expectRoomUnderKeys(el, { figure: false });
  } finally {
    await resetPage();
  }
});

it("checks direction on Save after entering an amount", async () => {
  const saveDrawerEntry = vi.fn();
  const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>("till-drawer-cash", {
    api: { saveDrawerEntry },
    printerId: "bar",
  });
  await enterAmount(el, "4.20");
  await userEvent.fill(input(el, "reason"), "Change");
  expect(action(el, "save").disabled).toBe(false);
  await userEvent.click(action(el, "save"));
  expect(el.shadowRoot!.querySelector(".movement")!.getAttribute("aria-invalid")).toBe("true");
  expect(action(el, "save").disabled).toBe(true);
  expect(saveDrawerEntry).not.toHaveBeenCalled();
  const group = el.shadowRoot!.querySelector(".movement")!;
  expect(group.getAttribute("aria-description")).toBe(en["form.required"]);
  expect(group.querySelector(".error")).toBeNull();
  const tiles = group.querySelectorAll("wt-choice-tile");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(tiles[0]);
  for (const tile of tiles) {
    expect(getComputedStyle(tile.shadowRoot!.querySelector("button")!).borderColor).toBe(
      tokenColour(el.shadowRoot!, "--wt-color-danger"),
    );
  }
  await choose(el, 0);
  expect(action(el, "save").disabled).toBe(false);
});
