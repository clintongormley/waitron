import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { SavedDrawerCount } from "../api/drawer-api.js";
import { NO_BOX_ANSWERING } from "../api/server-router.js";
import { codeMessage } from "../i18n/codes.js";
import { catalogues, es } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  openTillMore,
  pageAt,
  resetPage,
  tokenColour,
  tokenLength,
} from "../widgets/test-helpers.js";
import "../till-app.js";
import {
  WIDE_FONT,
  amountScreen,
  expectAmountInView,
  expectBigCentredAmount,
  expectOneKeypadColumn,
  expectRoomUnderKeys,
  shownAmount,
} from "../../test/amount-screen.js";
import { mountEquipmentApp, signIn } from "../../test/equipment-app.js";
import { galicianHoursAndDrawer } from "../i18n/strings/hours-and-drawer.js";
import type { TillDrawerClose } from "./till-drawer-close.js";

const previousLocale = currentLocale();
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale(previousLocale);
});

const drawer = { printerId: "bar", openingCash: "5.00" };
const first = {
  id: "first",
  personId: "ada",
  recordedAt: "2026-11-21T20:00:00.000Z",
  counted: "42.00",
  expected: "40.00",
  difference: "2.00",
  cashMovedWhileCounting: false,
  throughSequence: 7,
};
const pending = {
  ...drawer,
  state: "counted",
  first,
  recount: null,
  confirmSequence: 8,
  available: "42.00",
} as const;
const recounted = {
  ...pending,
  recount: { ...first, id: "recount", counted: "45.00", difference: "5.00", throughSequence: 8 },
  confirmSequence: 9,
  available: "45.00",
};

function api() {
  return {
    readDrawerClose: vi.fn().mockResolvedValue({ ...drawer, state: "new", startSequence: 7 }),
    openDrawer: vi.fn().mockRejectedValue({ code: "drawer.no_printer" }),
    saveDrawerCount: vi.fn().mockResolvedValue(pending),
    finishDrawerClose: vi.fn().mockResolvedValue({
      ...drawer,
      state: "finished",
      id: "close",
      firstCountId: "first",
      personId: "ada",
      recordedAt: first.recordedAt,
      bankWithdrawal: "39.00",
      amountLeft: "6.00",
      difference: "5.00",
      throughSequence: 9,
      slip: "unavailable",
    }),
  };
}

const action = (el: TillDrawerClose, name: string) =>
  el.shadowRoot?.querySelector<HTMLElement>(`[data-drawer-action="${name}"]`) ??
  (name === "back"
    ? el.shadowRoot?.querySelector("wt-top-bar")?.shadowRoot?.querySelector("wt-button")
    : null);
async function press(el: TillDrawerClose, name: string) {
  await vi.waitFor(() => expect(action(el, name)).toBeTruthy());
  await userEvent.click(page.elementLocator(action(el, name)!));
}
async function fill(el: TillDrawerClose, name: string, value: string) {
  if (name === "counted") {
    await userEvent.keyboard(value);
    return;
  }
  const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name=${name}]`)!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
}
const words = (el: TillDrawerClose) => el.shadowRoot?.textContent ?? "";

it.each([
  ["ca-ES", "Tanca el calaix", "Desa el recompte"],
  ["ca-ES-valencia", "Tanca el calaix", "Guarda el recompte"],
  [
    "eu-ES",
    catalogues["eu-ES"]["drawer_close.heading"]!,
    catalogues["eu-ES"]["drawer_close.save_count"]!,
  ],
  [
    "gl-ES",
    galicianHoursAndDrawer["drawer_close.heading"],
    galicianHoursAndDrawer["drawer_close.save_count"],
  ],
])("shows the drawer close and count action in %s", async (locale, heading, saveCount) => {
  setLocale(locale);
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: api(),
    printerId: "bar",
    opensDrawer: false,
  });
  await vi.waitFor(() => {
    expect(el.shadowRoot!.querySelector("wt-top-bar")?.heading).toBe(heading);
    expect(action(el, "count")?.textContent?.trim()).toBe(saveCount);
  });
});

it.each([
  ["en-GB", "Bar drawer · step 1 of 2"],
  [
    "es-ES",
    `${es["drawer_entry.printer"].replace("{printer}", "Bar")} · ${es["drawer_close.step_one"]}`,
  ],
])("names the drawer and the step under the heading in %s", async (locale, subtitle) => {
  setLocale(locale);
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: api(),
    printerId: "bar",
    printerName: "Bar",
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-top-bar")?.subtitle).toBe(subtitle),
  );
});

it("keeps the count blind until the keypad entry is saved and lets staff count again without opening", async () => {
  setLocale("en-GB");
  const requests = api();
  const counted = { ...first, counted: "412.30", expected: "415.00", difference: "-2.70" };
  let save!: (value: SavedDrawerCount) => void;
  requests.saveDrawerCount.mockReturnValueOnce(new Promise((resolve) => (save = resolve)));
  requests.saveDrawerCount.mockResolvedValue({
    ...recounted,
    recount: { ...counted, id: "recount", counted: "417.00", difference: "2.00" },
    available: "417.00",
  });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
    opensDrawer: true,
  });
  await vi.waitFor(() => expect(action(el, "count")).toHaveProperty("disabled", false));
  const pad = el.shadowRoot!.querySelector("till-numeric-pad");
  expect(pad).not.toBeNull();
  for (const key of "412.30") {
    await userEvent.click(
      page.elementLocator(pad!.shadowRoot!.querySelector(`[data-key="${key}"]`)!),
    );
  }
  await userEvent.keyboard("{Enter}");
  expect(requests.saveDrawerCount).toHaveBeenCalledExactlyOnceWith({
    printerId: "bar",
    startSequence: 7,
    counted: "412.30",
  });
  expect(words(el)).not.toContain("€415.00");
  save({ ...pending, first: counted, available: "412.30" });
  await vi.waitFor(() => expect(words(el)).toMatch(/Short by\s*€2\.70/));
  expect(words(el)).toContain("€415.00");
  expect(words(el)).not.toMatch(/[-−]\u2060?€2\.70/);
  await press(el, "recount");
  expect(words(el)).not.toContain("€415.00");
  expect(action(el, "count")).toHaveProperty("disabled", false);
  await userEvent.keyboard("417");
  await press(el, "count");
  await vi.waitFor(() => expect(words(el)).toMatch(/Over by\s*€2\.00/));
  expect(action(el, "recount")).toBeTruthy();
  expect(requests.openDrawer).toHaveBeenCalledOnce();
});

it("accepts zero counted and zero left and shows the saved close figures", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.saveDrawerCount.mockResolvedValue({
    ...pending,
    first: { ...first, counted: "0.00", expected: "0.00", difference: "0.00" },
    available: "0.00",
  });
  requests.finishDrawerClose.mockResolvedValue({
    ...drawer,
    state: "finished",
    id: "close",
    firstCountId: first.id,
    personId: first.personId,
    recordedAt: first.recordedAt,
    throughSequence: 8,
    difference: "0.00",
    amountLeft: "0.00",
    bankWithdrawal: "0.00",
    slip: "queued",
  });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
    printerName: "Bar",
    opensDrawer: true,
  });
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
  await userEvent.keyboard("0{Enter}");
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  expect(action(el, "recount")).toBeTruthy();
  const left =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=amountLeft]")!;
  expect(left.error).toBe("");
  await press(el, "finish");
  expect(left.error).toBe("The amount exceeds the cash available.");
  expect(left.shadowRoot?.querySelector('[part="currency"]')?.textContent).toBe("€");
  expect(action(el, "finish")).toHaveProperty("disabled", true);
  expect(requests.finishDrawerClose).not.toHaveBeenCalled();
  await fill(el, "amountLeft", "0");
  expect(words(el)).toMatch(/For the bank\s*€0\.00/);
  expect(action(el, "finish")?.textContent?.trim()).toBe("Finish and print the slip");
  await press(el, "finish");
  expect(requests.finishDrawerClose).toHaveBeenCalledExactlyOnceWith("first", {
    confirmSequence: 8,
    amountLeft: "0.00",
  });
  await vi.waitFor(() => expect(words(el)).toContain('Slip sent to "Bar" printer.'));
  expect(words(el)).toMatch(
    /Counted\s*€0\.00\s*No difference\s*Left in the drawer\s*€0\.00\s*For the bank\s*€0\.00/,
  );
});

it("opens the close dialog through a signed-in till's More menu when the drawer printer is off", async () => {
  setLocale("en-GB");
  const requests = api();
  const { el } = await mountEquipmentApp({
    ...requests,
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue({ roles: [], drawerPrinterId: "bar", opensDrawer: false }),
  });
  await signIn(el);
  const menu = await openTillMore(el.shadowRoot!.querySelector("till-shell")!, "bills");
  const drawerAction = await vi.waitFor(() => {
    const row = menu.querySelector<HTMLElement>(".drawer-close");
    expect(row).toBeTruthy();
    return row!;
  });
  await userEvent.click(drawerAction);
  await vi.waitFor(() =>
    expect(el.shadowRoot?.querySelector("till-drawer-close")?.shadowRoot?.textContent).toContain(
      "Open the drawer with the key",
    ),
  );
  expect(requests.openDrawer).not.toHaveBeenCalled();
});

it("saves the count before showing the difference, allows a recount and saves the withdrawal after using the key", async () => {
  setLocale("en-GB");
  const requests = api();
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
    opensDrawer: true,
  });
  await vi.waitFor(() => expect(words(el)).toContain("Open the drawer with the key"));
  expect(requests.openDrawer).toHaveBeenCalledOnce();
  expect(words(el)).not.toContain("Waitron expected");
  await fill(el, "counted", "42");
  await press(el, "count");
  expect(requests.saveDrawerCount).toHaveBeenCalledWith({
    printerId: "bar",
    startSequence: 7,
    counted: "42.00",
  });
  await vi.waitFor(() => expect(words(el)).toContain("Waitron expected"));
  expect(words(el)).toContain("€2.00");

  await press(el, "recount");
  requests.saveDrawerCount.mockResolvedValue(recounted);
  await fill(el, "counted", "45");
  await press(el, "count");
  expect(requests.saveDrawerCount).toHaveBeenLastCalledWith({
    printerId: "bar",
    startSequence: 8,
    counted: "45.00",
  });
  await vi.waitFor(() => expect(action(el, "recount")).toBeTruthy());
  const left =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=amountLeft]")!;
  expect(left.value).toBe("5.00");
  expect(words(el)).toContain("Same as the last close.");
  await fill(el, "amountLeft", "6");
  expect(words(el)).not.toContain("Same as the last close.");
  expect(words(el)).toContain("€39.00");
  await press(el, "finish");
  expect(requests.finishDrawerClose).toHaveBeenCalledWith("first", {
    confirmSequence: 9,
    amountLeft: "6.00",
  });
  await vi.waitFor(() =>
    expect(words(el)).toContain("No drawer printer was available for the slip."),
  );
  expect(words(el)).toMatch(/Counted\s*€45\.00\s*Over by\s*€5\.00/);
});

it("offers Count again when more cash has gone out than was counted", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose.mockResolvedValue({ ...recounted, available: "-40.00" });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() =>
    expect(footerError(el)).toBe("Cash moved after the count (−\u2060€85.00), so count again."),
  );
  expect(action(el, "recount")?.closest("wt-foot-button-bar")).toBeTruthy();
  expect(action(el, "recount")?.getAttribute("variant")).toBe("primary");
  expect(words(el)).not.toContain("Recount the drawer to finish");
  expect(action(el, "finish")).toBeNull();
  await press(el, "recount");
  await fill(el, "counted", "3.00");
  await press(el, "count");
  expect(requests.saveDrawerCount).toHaveBeenCalledExactlyOnceWith({
    printerId: "bar",
    counted: "3.00",
    startSequence: 9,
  });
});

it.each(["read", "finish"] as const)(
  "keeps the operator signed in when the %s is refused",
  async (stage) => {
    setLocale("en-GB");
    const requests = api();
    if (stage === "read") {
      requests.readDrawerClose.mockRejectedValue({ code: "authorization.not_permitted" });
    } else {
      requests.readDrawerClose.mockResolvedValue(pending);
      requests.finishDrawerClose.mockRejectedValue({ code: "authorization.not_permitted" });
    }
    const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
      api: requests,
      printerId: "bar",
    });
    if (stage === "finish") await press(el, "finish");
    if (stage === "read") {
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeTruthy(),
      );
    } else {
      await vi.waitFor(() =>
        expect(footerError(el)).toBe(codeMessage("authorization.not_permitted", currentLocale())),
      );
    }
    expect(action(el, "sign-in")).toBeNull();
    expect(requests.openDrawer).not.toHaveBeenCalled();
  },
);

it("explains the bank amount when a saved count is reopened after cash sales", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose.mockResolvedValue({ ...pending, available: "342.00" });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(words(el)).toContain("€337.00"));
  expect(words(el)).toContain("Cash moved after the count +€300.00");
  expect(footerError(el)).toBeUndefined();
  await press(el, "recount");
  expect(words(el)).not.toContain("€300.00");
});

it("resumes the saved count without a new kick and leaves it available on Back", async () => {
  const requests = api();
  requests.readDrawerClose.mockResolvedValue(pending);
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  expect(requests.openDrawer).not.toHaveBeenCalled();
  const closed = new Promise<void>((resolve) =>
    el.addEventListener("drawer-close-dismiss", () => resolve(), { once: true }),
  );
  await press(el, "back");
  await closed;
  expect(requests.finishDrawerClose).not.toHaveBeenCalled();
});

it.each(["light", "dark"] as const)(
  "exposes labeled count and withdrawal controls in %s",
  async (theme) => {
    const requests = api();
    requests.readDrawerClose.mockResolvedValue({ ...drawer, state: "new", startSequence: 7 });
    const { el, host } = await mountWidget<TillDrawerClose>(
      "till-drawer-close",
      { api: requests, printerId: "bar" },
      theme,
    );
    await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
    expect(requests.openDrawer).not.toHaveBeenCalled();
    await expectNoA11yViolations(host);
    await fill(el, "counted", "42");
    await press(el, "count");
    await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
    await expectNoA11yViolations(host);
  },
);

const footerError = (el: TillDrawerClose) =>
  el.shadowRoot?.querySelector("[data-drawer-feedback] [data-error]")?.textContent;

it("does not kick the drawer when the dialog closed before its read answered", async () => {
  const requests = api();
  let answer!: (value: unknown) => void;
  const read = new Promise((resolve) => (answer = resolve));
  requests.readDrawerClose.mockReturnValue(read);
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
    opensDrawer: true,
  });
  el.remove();
  answer({ ...drawer, state: "new", startSequence: 7 });
  await read;
  expect(requests.openDrawer).not.toHaveBeenCalled();
});

it("retries a silent first drawer read before opening the drawer", async ({ onTestFinished }) => {
  onTestFinished(resetPage);
  await pageAt(390, 844);
  setLocale("es-ES");
  const requests = api();
  let answer!: (value: unknown) => void;
  const firstRead = new Promise((resolve) => (answer = resolve));
  requests.readDrawerClose.mockReturnValueOnce(firstRead);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
    opensDrawer: true,
  });

  await vi.advanceTimersByTimeAsync(300);
  expect(el.shadowRoot!.querySelector("wt-placeholder")).toBeTruthy();
  expect(action(el, "count")).toBeNull();
  expect(requests.openDrawer).not.toHaveBeenCalled();

  // A fresh read can recover without waiting for the first request to answer.
  const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  await vi.advanceTimersByTimeAsync(14_700);
  vi.useRealTimers();
  expect(retry()).toBeTruthy();
  expect(el.shadowRoot!.querySelector("wt-placeholder")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-first-read-status]")?.textContent?.trim()).toBe(
    readStateCopy("es-ES").waiting,
  );
  const body = el
    .shadowRoot!.querySelector("wt-dialog")!
    .shadowRoot!.querySelector('[part="body"]')!;
  expect(retry()!.getBoundingClientRect().right).toBeLessThanOrEqual(
    body.getBoundingClientRect().right,
  );
  await userEvent.click(page.elementLocator(retry()!));
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());

  answer({ ...drawer, state: "new", startSequence: 6 });
  await firstRead;
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(requests.openDrawer).toHaveBeenCalledOnce();
  expect(retry()).toBeNull();
});

it("reports a drawer refusal when the read answers for another drawer", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose.mockResolvedValue({ ...pending, printerId: "kitchen" });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() =>
    expect(footerError(el)).toBe("Could not continue with this drawer or count."),
  );
  expect(action(el, "finish")).toBeNull();
  expect(el.shadowRoot?.querySelector("[name=amountLeft]")).toBeNull();
});

it("draws visible placeholders against the dark drawer panel", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const requests = api();
  requests.readDrawerClose.mockReturnValue(new Promise(() => {}));
  const { el } = await mountWidget<TillDrawerClose>(
    "till-drawer-close",
    { api: requests, printerId: "bar" },
    "dark",
  );
  await vi.advanceTimersByTimeAsync(300);
  const shape = el.shadowRoot!.querySelector("wt-placeholder")!;
  const panel = el.shadowRoot!.querySelector("wt-full-screen-panel")!;
  expect(getComputedStyle(shape).backgroundColor).not.toBe(getComputedStyle(panel).backgroundColor);
});

it("uses the generic refusal and retries when the first drawer read returns an unknown failure", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose.mockRejectedValueOnce({ code: "server.internal", status: 500 });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-status]")?.textContent?.trim()).toBe(
      "Request unsuccessful, please try again.",
    ),
  );
  expect(action(el, "sign-in")).toBeNull();
  expect(action(el, "count")).toBeNull();
  await userEvent.click(
    page.elementLocator(el.shadowRoot!.querySelector("[data-first-read-retry]")!),
  );
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
});

it("names the unreachable box when the drawer router finds none answering", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose.mockRejectedValue({ code: NO_BOX_ANSWERING, status: 503 });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-status]")?.textContent).toContain(
      "Can't reach the box.",
    ),
  );
});

it.each(["", "4.567"])("refuses an invalid count %s without saving", async (value) => {
  setLocale("en-GB");
  const requests = api();
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
  if (value) await fill(el, "counted", value);
  await press(el, "count");
  await vi.waitFor(() =>
    expect(
      el.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        'wt-price-input[name="counted"]',
      )?.error,
    ).toBe(
      value ? "The amount must be zero or more with up to two decimal places." : EMPTY_REQUIRED,
    ),
  );
  expect(el.shadowRoot!.querySelector("wt-price-input")!.required).toBe(true);
  await expect
    .poll(() => el.shadowRoot!.activeElement)
    .toBe(el.shadowRoot!.querySelector("wt-price-input"));
  expect(footerError(el)).toBeUndefined();
  expect((action(el, "count") as HTMLElementTagNameMap["wt-button"]).disabled).toBe(true);
  expect(requests.saveDrawerCount).not.toHaveBeenCalled();
});

it("saves the count once when the button is pressed twice before the dialog redraws", async () => {
  const requests = api();
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
  await fill(el, "counted", "42");
  await el.updateComplete;
  const button = action(el, "count")!;
  button.click();
  button.click();
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  expect(requests.saveDrawerCount).toHaveBeenCalledOnce();
});

it("takes the keyboard from the keypad to cash left after Enter saves the count", async () => {
  const requests = api();
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
  await fill(el, "counted", "42");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(requests.saveDrawerCount).toHaveBeenCalledWith({
      printerId: "bar",
      startSequence: 7,
      counted: "42.00",
    }),
  );
  const left = el.shadowRoot!.querySelector("wt-price-input")!;
  const input = left.shadowRoot!.querySelector("input")!;
  await vi.waitFor(() => expect(left.shadowRoot!.activeElement).toBe(input));
  const descriptions = input.getAttribute("aria-describedby")!.split(" ");
  const announced = descriptions
    .map((id) => left.shadowRoot!.getElementById(id)?.textContent)
    .join(" ");
  expect(announced).toContain("You counted €42.00. Waitron expected €40.00. Over by €2.00.");
  expect(left.value).toBe("5.00");
  input.select();
  await userEvent.keyboard("7");
  expect(left.value).toBe("7");
});

it("keeps the typed amount and updates For the bank when cash moves before Finish", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose.mockResolvedValueOnce(pending).mockResolvedValueOnce({
    ...pending,
    available: "45.00",
    confirmSequence: 9,
  });
  requests.finishDrawerClose.mockRejectedValueOnce({ code: "drawer.close_changed" });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  await fill(el, "amountLeft", "6");
  expect(words(el)).toMatch(/For the bank\s*€36\.00/);
  await press(el, "finish");
  await vi.waitFor(() => expect(words(el)).toMatch(/For the bank\s*€39\.00/));
  expect(footerError(el)).toBe(
    "Not closed: cash moved after the count (+€3.00). Check For the bank, then finish again.",
  );
  await press(el, "finish");
  expect(requests.finishDrawerClose).toHaveBeenLastCalledWith("first", {
    amountLeft: "6.00",
    confirmSequence: 9,
  });
});

it.each(["drawer.close_changed", "drawer.close_not_found"])(
  "reloads the same count and explains the refusal when finishing fails with %s",
  async (code) => {
    setLocale("en-GB");
    const requests = api();
    requests.readDrawerClose.mockResolvedValue(pending);
    requests.finishDrawerClose.mockRejectedValue({ code });
    const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
      api: requests,
      printerId: "bar",
    });
    await press(el, "finish");
    await vi.waitFor(() => expect(requests.readDrawerClose).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(footerError(el)).toBe("The box refused this step of the drawer close."),
    );
    expect(action(el, "finish")).toBeTruthy();
  },
);

it("reports a refusal when the reload after a refused finish shows another count", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose
    .mockResolvedValueOnce(pending)
    .mockResolvedValueOnce({ ...pending, first: { ...first, id: "other" } });
  requests.finishDrawerClose.mockRejectedValue({ code: "drawer.close_changed" });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await press(el, "finish");
  await vi.waitFor(() =>
    expect(footerError(el)).toBe("Could not continue with this drawer or count."),
  );
  expect(action(el, "finish")).toBeNull();
});

it("says the drawer could not be read when the reload after a refused finish fails", async () => {
  const requests = api();
  requests.readDrawerClose.mockResolvedValueOnce(pending).mockRejectedValue(new TypeError("lost"));
  requests.finishDrawerClose.mockRejectedValue({ code: "drawer.close_changed" });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await press(el, "finish");
  await vi.waitFor(() => expect(footerError(el)).toBe(t("drawer_close.read_failed")));
  expect(action(el, "finish")).toBeNull();
});

it.each(["drawer.close_changed", "drawer.no_printer"])(
  "reports a drawer or count refusal when the first count is refused with %s",
  async (code) => {
    setLocale("en-GB");
    const requests = api();
    requests.saveDrawerCount.mockRejectedValue({ code });
    const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
      api: requests,
      printerId: "bar",
    });
    await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
    await fill(el, "counted", "42");
    await press(el, "count");
    await vi.waitFor(() =>
      expect(footerError(el)).toBe("Could not continue with this drawer or count."),
    );
    expect(action(el, "count")).toBeNull();
    expect(requests.readDrawerClose).toHaveBeenCalledOnce();
  },
);

it("keeps the count open and says the save failed when refused for another reason", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.saveDrawerCount.mockRejectedValue({ code: "server.unavailable" });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
  await fill(el, "counted", "42");
  await press(el, "count");
  await vi.waitFor(() => expect(footerError(el)).toBe("Request unsuccessful, please try again."));
  expect(action(el, "count")).toBeTruthy();
});

it.each([
  ["en-GB", "Request unsuccessful, please try again."],
  ...["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"].map((locale) => [
    locale,
    codeMessage("server.internal", locale),
  ]),
])(
  "says only that the request failed when a save is refused for an unknown reason, in %s",
  async (locale, sentence) => {
    setLocale(locale!);
    const requests = api();
    requests.saveDrawerCount.mockRejectedValue({ code: "made.up" });
    const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
      api: requests,
      printerId: "bar",
    });
    await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
    await fill(el, "counted", "42");
    await press(el, "count");
    await vi.waitFor(() => expect(footerError(el)).toBe(sentence));
    expect(el.shadowRoot!.querySelector("[data-drawer-feedback]")!.textContent!.trim()).toBe(
      sentence,
    );
  },
);

it.each([{ code: "storage.disk_full" }, { code: "venue.time_zone_not_ready", reason: "missing" }])(
  "says why a count was refused when the till has words for it: $code",
  async (refusal) => {
    const requests = api();
    requests.saveDrawerCount.mockRejectedValue(refusal);
    const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
      api: requests,
      printerId: "bar",
    });
    await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
    await fill(el, "counted", "42");
    await press(el, "count");
    await vi.waitFor(() =>
      expect(footerError(el)).toBe(
        codeMessage(refusal.code, currentLocale(), { reason: refusal.reason }),
      ),
    );
  },
);

it("types the amount left on the till keypad, replacing the last close's amount, and refuses more than the cash available", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose.mockResolvedValue(pending);
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  const left = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    'wt-price-input[name="amountLeft"]',
  )!;
  expect(left.getAttribute("inputmode")).toBe("none");
  const pad = el.shadowRoot!.querySelector("till-numeric-pad");
  expect(pad).not.toBeNull();
  const key = async (name: string) => {
    await userEvent.click(
      page.elementLocator(pad!.shadowRoot!.querySelector(`[data-key="${name}"]`)!),
    );
    await el.updateComplete;
  };
  expect(left.value).toBe("5.00");
  for (const name of ["5", "0"]) await key(name);
  expect(left.value).toBe("50");
  expect(left.error).toBe("");
  await press(el, "finish");
  await vi.waitFor(() => expect(left.error).toBe("The amount exceeds the cash available."));
  expect(footerError(el)).toBeUndefined();
  expect((action(el, "finish") as HTMLElementTagNameMap["wt-button"]).disabled).toBe(true);
  await userEvent.keyboard("{Enter}");
  expect(requests.finishDrawerClose).not.toHaveBeenCalled();

  for (const name of ["backspace", "backspace", "2", ".", "5"]) await key(name);
  await vi.waitFor(() => expect(left.error).toBe(""));
  expect(left.value).toBe("2.5");
  expect(words(el)).toContain("€39.50");
  await press(el, "finish");
  expect(requests.finishDrawerClose).toHaveBeenCalledExactlyOnceWith("first", {
    confirmSequence: 8,
    amountLeft: "2.50",
  });
});

it("finishes nothing on a page Enter while the amount left is the last close's, untouched", async () => {
  const requests = api();
  requests.readDrawerClose.mockResolvedValue(pending);
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  expect(el.shadowRoot!.querySelector<HTMLInputElement>('[name="amountLeft"]')!.value).toBe("5.00");
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(requests.finishDrawerClose).not.toHaveBeenCalled();
});

it("finishes on a page Enter once the amount left was typed on the keypad", async () => {
  const requests = api();
  requests.readDrawerClose.mockResolvedValue(pending);
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  await userEvent.click(page.elementLocator(pad.shadowRoot!.querySelector('[data-key="4"]')!));
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(requests.finishDrawerClose).toHaveBeenCalledExactlyOnceWith("first", {
      confirmSequence: 8,
      amountLeft: "4.00",
    }),
  );
});

it("keeps the For the bank row while the amount left is refused, with a dash in it", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.readDrawerClose.mockResolvedValue(pending);
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  const left = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    'wt-price-input[name="amountLeft"]',
  )!;
  expect(words(el)).toMatch(/For the bank\s*€37\.00/);
  await fill(el, "amountLeft", "50");
  expect(left.error).toBe("");
  await press(el, "finish");
  await vi.waitFor(() => expect(left.error).toBe("The amount exceeds the cash available."));
  expect(words(el)).toMatch(/For the bank\s*–/);
  await fill(el, "amountLeft", "");
  await el.updateComplete;
  expect(words(el)).toMatch(/For the bank\s*–/);
});

it.each([
  [390, 844],
  [1024, 768],
])(
  "at %i × %i draws the count as one big centred amount under its label and the keypad at the foot",
  async (width, height) => {
    setLocale("en-GB");
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, height);
    try {
      const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
        api: api(),
        printerId: "bar",
        printerName: "Bar",
      });
      await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
      await userEvent.keyboard("412.30");
      expect(el.shadowRoot!.textContent).not.toContain(
        "Waitron shows what it expected after you save.",
      );
      expect(el.shadowRoot!.querySelector("#count-note, [aria-describedby=count-note]")).toBeNull();
      await expectBigCentredAmount(el, "Count all the cash in the drawer", []);
      await expectOneKeypadColumn(el, []);
    } finally {
      await page.viewport(size.width, size.height);
    }
  },
);

it.each([
  ["en-GB", "€0.00"],
  ["es-ES", "0,00€"],
])(
  "shows the empty count and recount with a zero in the person's language, as Pay's An amount does, in %s",
  async (locale, zero) => {
    setLocale(locale);
    const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
      api: api(),
      printerId: "bar",
    });
    await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
    expect((await shownAmount(el)).text).toBe(zero);
    await userEvent.keyboard("42{Enter}");
    await press(el, "recount");
    await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
    expect((await shownAmount(el)).text).toBe(zero);
  },
);

it.each(
  [
    [844, 390],
    [740, 360],
    [667, 375],
    [640, 360],
  ].flatMap(([width, height]) =>
    [
      ["en-GB", "12345.67"],
      ["es-ES", "12345,67"],
    ].map(([locale, shown]) => [width!, height!, locale!, shown!] as const),
  ),
)(
  "at %i × %i in %s, fits the whole of %s in a wide font beside twelve full-size keys",
  async (width, height, locale, shown) => {
    setLocale(locale);
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, height);
    try {
      const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
        api: api(),
        printerId: "bar",
        printerName: "Bar",
      });
      el.style.setProperty("--wt-font-family", WIDE_FONT);
      await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
      await userEvent.keyboard("12345.67");
      const root = el.shadowRoot!;
      const field = root.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        'wt-price-input[name="counted"]',
      )!;
      await field.updateComplete;
      await expectAmountInView(el, shown, { allKeys: true });
      // Compare at 40 px because the shared amount shrinks to fit the narrowest column.
      const typed = field.shadowRoot!.querySelector('[part~="amount"]')!;
      const style = getComputedStyle(typed);
      expect(style.fontFamily).toBe(WIDE_FONT);
      expect((typed.scrollWidth * 40) / parseFloat(style.fontSize)).toBeGreaterThan(200);
      const top = root.querySelector("wt-top-bar")!.getBoundingClientRect().bottom;
      const footTop = root.querySelector("[slot=footer]")!.getBoundingClientRect().top;
      const keys = [
        ...root.querySelector("till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]"),
      ].map((key) => key.getBoundingClientRect());
      expect(keys).toHaveLength(12);
      expect(Math.min(...keys.map((key) => key.width))).toBeGreaterThanOrEqual(44);
      for (const box of [
        root.querySelector("[data-amount-entry-label]")!.getBoundingClientRect(),
        field.getBoundingClientRect(),
        ...keys,
      ]) {
        expect(box.top).toBeGreaterThanOrEqual(top - 0.5);
        expect(box.bottom).toBeLessThanOrEqual(footTop + 0.5);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width + 0.5);
      }
    } finally {
      await page.viewport(size.width, size.height);
    }
  },
);

it.each([
  ["en-GB", "2412.30"],
  ["es-ES", "2412,30"],
])(
  "at 568 × 320 in %s, keeps the drawer's note readable beside the whole of %s in a wide font",
  async (locale, shown) => {
    setLocale(locale);
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(568, 320);
    try {
      const requests = api();
      requests.openDrawer.mockResolvedValue(undefined);
      const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
        api: requests,
        printerId: "bar",
        printerName: "Bar",
        opensDrawer: true,
      });
      el.style.setProperty("--wt-font-family", WIDE_FONT);
      await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
      await userEvent.keyboard("2412.30");
      const root = el.shadowRoot!;
      const field = root.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        'wt-price-input[name="counted"]',
      )!;
      await field.updateComplete;
      const note = root.querySelector(".note")!;
      expect(note.textContent!.trim()).toBe(t("drawer_close.key_if_needed"));
      const words = document.createRange();
      words.selectNodeContents(note);
      const text = words.getBoundingClientRect();
      const box = note.getBoundingClientRect();
      expect(text.width).toBeGreaterThan(0);
      expect(text.left).toBeGreaterThanOrEqual(box.left);
      expect(text.right).toBeLessThanOrEqual(box.right);
      expect(box.right).toBeLessThanOrEqual(field.getBoundingClientRect().left);
      expect(text.bottom).toBeLessThanOrEqual(
        root.querySelector("[slot=footer]")!.getBoundingClientRect().top,
      );
      const typed = field.shadowRoot!.querySelector<HTMLInputElement>('[part~="amount"]')!;
      expect(typed.value).toBe(shown);
      expect(typed.scrollWidth).toBeLessThanOrEqual(typed.clientWidth);
    } finally {
      await page.viewport(size.width, size.height);
    }
  },
);

/** Step 2 of a close that was short, so Count again shows, at the last close's 150.00. */
async function mountStepTwo() {
  const requests = api();
  const counted = { ...first, counted: "2412.30", expected: "2415.00", difference: "-2.70" };
  requests.readDrawerClose.mockResolvedValue({
    ...pending,
    openingCash: "150.00",
    first: counted,
    available: "2412.30",
  });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
    printerName: "Bar",
    opensDrawer: true,
  });
  await vi.waitFor(() => expect(action(el, "finish")).toBeTruthy());
  return el;
}

it.each([
  [390, 844],
  [1024, 768],
])(
  "at %i × %i draws the amount left big and centred over the last close's line and For the bank, in one column with the keypad at the foot",
  async (width, height) => {
    try {
      await pageAt(width, height);
      setLocale("en-GB");
      const el = await mountStepTwo();
      expect(words(el)).not.toContain("Count again once");
      const under = [".left-hint", "wt-card"];
      await expectBigCentredAmount(el, "Leave in the drawer for the next service", under);
      await expectOneKeypadColumn(el, under);
      if (width > 390) return;
      const { pad, footTop } = await amountScreen(el);
      expect(pad.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop);
    } finally {
      await resetPage();
    }
  },
);

it.each([
  ["en-GB", "€150.00", "€0.00"],
  ["es-ES", "150,00€", "0,00€"],
])(
  "shows the last close's amount as the amount left, and a grey zero once it is cleared, in %s",
  async (locale, last, zero) => {
    setLocale(locale);
    const el = await mountStepTwo();
    expect((await shownAmount(el)).text).toBe(last);
    await userEvent.keyboard("{Backspace}");
    await vi.waitFor(async () =>
      expect(await shownAmount(el)).toEqual({
        text: zero,
        colour: tokenColour(el.shadowRoot!, "--wt-color-text-muted"),
      }),
    );
  },
);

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
  "at %i × %i in %s keeps the amount left's label and the whole of %s in view in a wide font, clear of the result and the keypad, scrolled to at 568 × 320",
  async (width, height, locale, shown) => {
    try {
      await pageAt(width, height);
      setLocale(locale);
      const el = await mountStepTwo();
      el.style.setProperty("--wt-font-family", WIDE_FONT);
      await userEvent.keyboard("2412.30");
      const { entry, keys, label, words, footTop } = await amountScreen(el);
      for (const row of words.querySelectorAll(".figures > div")) {
        const [name, amount] = ["dt", "dd"].map((part) => {
          const text = document.createRange();
          text.selectNodeContents(row.querySelector(part)!);
          return text.getBoundingClientRect();
        });
        expect(name!.right <= amount!.left || name!.bottom <= amount!.top, row.textContent!).toBe(
          true,
        );
      }
      // The result and the amount together are taller than the smallest phone.
      if (height === 320) label.scrollIntoView({ block: "start" });
      expect(keys[3]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop);
      await expectAmountInView(el, shown, { allKeys: width >= 740 });
      if (width < 740) return;
      const bank = entry.querySelector("wt-card")!.getBoundingClientRect();
      expect(bank.bottom).toBeLessThanOrEqual(footTop);
    } finally {
      await resetPage();
    }
  },
);

it.each([
  [667, 375, true],
  [568, 320, false],
])(
  "at %i × %i, scrolled to its end, leaves room between the last keypad row and the foot on step 2",
  async (width, height, figure) => {
    try {
      await pageAt(width, height);
      setLocale("en-GB");
      await expectRoomUnderKeys(await mountStepTwo(), { figure });
    } finally {
      await resetPage();
    }
  },
);

it("leaves For the bank the gap Cash leaves above Why, under the last close's line and under a cleared amount", async () => {
  try {
    await pageAt(390, 844);
    setLocale("en-GB");
    const el = await mountStepTwo();
    const { entry, field } = await amountScreen(el);
    const gap = tokenLength(el.shadowRoot!, "--wt-space-3");
    const above = (part: Element) =>
      entry.querySelector("wt-card")!.getBoundingClientRect().top -
      part.getBoundingClientRect().bottom;
    expect(above(entry.querySelector(".left-hint")!)).toBeCloseTo(gap);
    await userEvent.keyboard("{Backspace}");
    await vi.waitFor(() => expect(entry.querySelector(".left-hint")).toBeNull());
    expect(above(field)).toBeCloseTo(gap);
  } finally {
    await resetPage();
  }
});

it("on a phone on its side keeps the result in one column when cash moved after the count and only a recount is left", async () => {
  try {
    await pageAt(844, 390);
    setLocale("en-GB");
    const requests = api();
    requests.readDrawerClose.mockResolvedValue({ ...pending, available: "-1.00" });
    const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
      api: requests,
      printerId: "bar",
    });
    await vi.waitFor(() => expect(action(el, "recount")).toBeTruthy());
    const root = el.shadowRoot!;
    expect(root.querySelector("till-numeric-pad")).toBeNull();
    const result = root.querySelector("wt-card")!.getBoundingClientRect();
    const reason = page
      .getByText("Cash moved after the count (−\u2060€43.00), so count again.")
      .element()
      .getBoundingClientRect();
    expect(reason.top).toBeGreaterThanOrEqual(result.bottom);
    expect(reason.bottom).toBeLessThanOrEqual(action(el, "recount")!.getBoundingClientRect().top);
    expect(result.left).toBeGreaterThanOrEqual(16);
  } finally {
    await resetPage();
  }
});

it("draws the closed tick as the shared success mark, at the drawer close's own size", async () => {
  setLocale("en-GB");
  const requests = api();
  requests.saveDrawerCount.mockResolvedValue({
    ...pending,
    first: { ...first, counted: "0.00", expected: "0.00", difference: "0.00" },
    available: "0.00",
  });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
    printerName: "Bar",
    opensDrawer: true,
  });
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
  await userEvent.keyboard("0{Enter}");
  await fill(el, "amountLeft", "0");
  await press(el, "finish");
  const mark = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector<HTMLElement>(".large-success-mark");
    expect(found).not.toBeNull();
    return found!;
  });
  const icon = mark.querySelector('wt-icon[name="check"]')!;
  expect(icon).not.toBeNull();
  expect(mark.getBoundingClientRect()).toMatchObject({ width: 64, height: 64 });
  expect(icon.getBoundingClientRect()).toMatchObject({ width: 36, height: 36 });
});

it("draws a refused count's red line in the foot, 12 px above Save the count", async () => {
  const requests = api();
  requests.saveDrawerCount.mockRejectedValue({ code: "made.up" });
  const { el } = await mountWidget<TillDrawerClose>("till-drawer-close", {
    api: requests,
    printerId: "bar",
  });
  await vi.waitFor(() => expect(action(el, "count")).toBeTruthy());
  await fill(el, "counted", "42");
  await press(el, "count");
  await vi.waitFor(() => expect(footerError(el)).toBeTruthy());
  const line = el.shadowRoot!.querySelector("[data-drawer-feedback] [data-error]")!;
  const button = action(el, "count")!.getBoundingClientRect();
  expect(button.top - line.getBoundingClientRect().bottom).toBeCloseTo(12, 1);
  expect(line.getBoundingClientRect().left).toBeCloseTo(button.left, 1);
});
