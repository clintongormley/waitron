import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { html, type LitElement } from "lit";
import { NEW_TAB_LINK_LABELS } from "@waitron/shared";
import {
  cleanupWidgets,
  mountHandheldFloor,
  mountWidget,
  namedIcons,
  openTillMore,
} from "./test-helpers.js";
import "../screens/till-floor-screen.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import type { TillManagerPin } from "./till-manager-pin.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";

const loadLocales = async () => [
  { code: "en-GB", label: "English" },
  { code: "es-ES", label: "Spanish" },
];

afterEach(cleanupWidgets);

it("hands over the PIN pad and saves only after the two entries match", async () => {
  const listManagerPinStaff = async () => [
    { personId: "staff-1", displayName: "Lucy Lane", firstNames: "Lucy", hasPin: true },
  ];
  const putManagerPin = vi.fn(async () => {});
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "phone-portrait",
    activeScreen: "floor",
    operatorName: "Alex Reed",
  });
  const more = await openTillMore(el);
  expect(more.querySelector('[data-floor-layer-link="manager-pin"]')).toBeNull();
  el.managerPin = { api: { listManagerPinStaff, putManagerPin }, session: 1 };
  await el.updateComplete;
  await page.getByRole("button", { name: "Set someone's PIN" }).click();
  const colleague = page.getByRole("button", { name: /Lucy Lane.*Has a PIN/ });
  await expect.element(colleague).toBeVisible();
  expect.soft(getComputedStyle(colleague.element()).fontSize).toBe("16px");
  await colleague.click();
  await expect.element(page.getByRole("heading", { name: "Lucy, choose your PIN" })).toBeVisible();
  await expect.element(page.getByText("Set up by Alex Reed")).toBeVisible();
  const firstKey = page.getByRole("button", { name: "1", exact: true }).element();
  const style = getComputedStyle(firstKey);
  expect(style.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect.soft(style.justifyContent).toBe("center");
  expect
    .soft(parseFloat(style.borderRadius))
    .toBeLessThan(firstKey.getBoundingClientRect().height / 2);
  expect.soft(parseFloat(style.borderTopWidth)).toBeGreaterThan(0);
  const firstKeyTop = firstKey.getBoundingClientRect().top;
  const thirdKey = page.getByRole("button", { name: "3", exact: true }).element();
  const padWidth = thirdKey.getBoundingClientRect().right - firstKey.getBoundingClientRect().left;
  const next = page.getByRole("button", { name: "Next", exact: true });
  expect.soft(next.element().getBoundingClientRect().width).toBeCloseTo(padWidth, 0);
  await page.getByRole("button", { name: "2", exact: true }).click();
  const entry = page
    .getByRole("heading", { name: "Lucy, choose your PIN" })
    .element()
    .closest(".entry")!;
  expect(entry.querySelectorAll("[data-pin-dot]")).toHaveLength(1);
  await expect.element(page.elementLocator(entry.querySelector("[data-pin-dot]")!)).toBeVisible();
  await userEvent.keyboard("468");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  expect(putManagerPin).not.toHaveBeenCalled();
  await userEvent.keyboard("2460");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(page.getByText("The PINs do not match.")).toBeVisible();
  expect.soft(firstKey.getBoundingClientRect().top).toBeCloseTo(firstKeyTop, 0);
  expect(putManagerPin).not.toHaveBeenCalled();
  expect(page.getByRole("heading", { level: 1 }).element().textContent).toBe(
    "Lucy, choose your PIN",
  );
  await userEvent.keyboard("1357");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await userEvent.keyboard("1357");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(putManagerPin).toHaveBeenCalledExactlyOnceWith("staff-1", "1357");
  await expect.element(page.getByRole("dialog", { name: /repeat/i })).not.toBeInTheDocument();
});

it.each([
  ["person.holds_more", "You can't set this person's PIN."],
  ["authorization.not_permitted", "You can't set this person's PIN."],
  ["person.not_found", "This account is no longer active."],
])("explains a refused PIN save for %s", async (code, message) => {
  await mountWidget<TillManagerPin>("till-manager-pin", {
    manager: "Alex Reed",
    person: { personId: "staff-1", displayName: "Lucy Lane", firstNames: "Lucy", hasPin: true },
    api: {
      putManagerPin: async () => {
        throw Object.assign(new Error(code), { code });
      },
    },
  });
  await expect.element(page.getByRole("heading", { name: "Lucy, choose your PIN" })).toBeVisible();
  await userEvent.keyboard("2468");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await userEvent.keyboard("2468");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const refusal = page.getByRole("alert");
  await expect.element(refusal).toBeVisible();
  expect(refusal.element().textContent?.trim()).toBe(message);
  expect(refusal.element().previousElementSibling?.localName).toBe("till-numeric-pad");
});

it("keeps the failed roster's retry outlined and centres the empty result", async () => {
  const listManagerPinStaff = vi
    .fn<() => Promise<[]>>()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue([]);
  const { el } = await mountWidget<TillShell>("till-shell", {
    activeScreen: "floor",
    formFactor: "phone-portrait",
    managerPin: { session: 1, api: { listManagerPinStaff, putManagerPin: async () => {} } },
  });
  const more = await openTillMore(el);
  await page.getByRole("button", { name: "Set someone's PIN" }).click();
  const retry = page.getByRole("button", { name: t("server.try_again") });
  await expect.element(retry).toBeVisible();
  const roster = more.querySelector("till-manager-pin-staff")!;
  const notice = roster.shadowRoot!.querySelector(".first-read-notice")!;
  expect.soft(notice.getBoundingClientRect().left - roster.getBoundingClientRect().left).toBe(24);
  const retryStyle = getComputedStyle(retry.element());
  expect.soft(parseFloat(retryStyle.borderTopWidth)).toBeGreaterThan(0);
  expect.soft(parseFloat(retryStyle.fontWeight)).toBeGreaterThanOrEqual(600);
  await retry.click();
  const empty = page.getByText(t("login.no_staff"), { exact: true });
  await expect.element(empty).toBeVisible();
  expect(getComputedStyle(empty.element()).textAlign).toBe("center");
});

describe("the Point of Sale shell", () => {
  it("unknown clock state offers Retry and disables clock writes", async () => {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      operatorName: "Ana",
      clockAvailable: true,
      clockError: "Could not read the clock",
      clockState: null,
    });
    const more = await openTillMore(el);
    const retry = more.querySelector("[data-clock-retry]")!;
    expect(retry).not.toBeNull();
    const group = retry.closest("section")!;
    const message = group.querySelector(".clock-message")!;
    expect.soft(message.getBoundingClientRect().left - group.getBoundingClientRect().left).toBe(20);
    const line = (el: Element) => parseFloat(getComputedStyle(el).borderBottomWidth);
    expect(line(group) + line(retry)).toBe(1);
    expect(
      el.shadowRoot!.querySelector("[data-clock-action]")?.hasAttribute("disabled") ?? true,
    ).toBe(true);
    expect(el.shadowRoot!.querySelector(".logout")?.hasAttribute("disabled")).toBe(false);
    expect(more.querySelector(".clock-message")?.textContent).toBe("Could not read the clock");
    expect(more.querySelector("[data-clock-state]")).toBeNull();
  });
  it("omits the language chooser when loadLocales is not supplied (no throw-on-open surface)", async () => {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      activeScreen: "floor",
    });
    expect(el.shadowRoot!.querySelector("wt-language-chooser")).toBeNull();
  });

  it("omits the kitchen display's theme chooser with its language chooser when loadLocales is not supplied", async () => {
    const { el } = await mountWidget<TillShell>("till-shell", { kiosk: true });
    expect(el.shadowRoot!.querySelector("wt-theme-chooser")).toBeNull();
  });

  it("makes the body inert while a drill-in is slotted", async () => {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      activeScreen: "floor",
    });
    expect(el.shadowRoot!.querySelector<HTMLElement>("main.body")!.hasAttribute("inert")).toBe(
      false,
    );
    const drill = document.createElement("div");
    drill.slot = "drill";
    el.appendChild(drill);
    // `slotchange` fires on a microtask AFTER the assignment, then re-renders — the first
    // `updateComplete` lets that fire, the second awaits the slotchange-driven re-render.
    await el.updateComplete;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<HTMLElement>("main.body")!.hasAttribute("inert")).toBe(
      true,
    );
    expect(el.shadowRoot!.querySelector<HTMLElement>(".drill")!.hasAttribute("hidden")).toBe(false);
  });

  it("keeps a drill-in over the service screen after scrolling", async () => {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      loadLocales: async () => [{ code: "en-GB", label: "English" }],
    });
    const content = document.createElement("div");
    content.style.height = "3000px";
    el.appendChild(content);
    await el.updateComplete;
    const region = el.shadowRoot!.querySelector<HTMLElement>(".region")!;
    const body = el.shadowRoot!.querySelector<HTMLElement>(".body")!;
    body.scrollTop = body.scrollHeight;
    expect(body.scrollTop).toBeGreaterThan(0);
    const drillContent = document.createElement("div");
    drillContent.slot = "drill";
    drillContent.textContent = "Order details";
    el.appendChild(drillContent);
    await el.updateComplete;
    await el.updateComplete;
    const drill = el.shadowRoot!.querySelector<HTMLElement>(".drill")!;
    expect(drill.getBoundingClientRect().top).toBeCloseTo(region.getBoundingClientRect().top, 0);
    expect(drill.getBoundingClientRect().bottom).toBeCloseTo(
      region.getBoundingClientRect().bottom,
      0,
    );
    expect(el.shadowRoot!.querySelector<HTMLElement>("main.body")!.inert).toBe(true);
  });

  it("suppresses the whole operator header in kiosk mode, rendering only the body", async () => {
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "kds",
      activeScreen: "kitchen",
      operatorName: "Ana",
      affordances: [],
      kiosk: true,
    });
    expect(el.shadowRoot!.querySelector(".tab")).toBeNull(); // no tab bar
    expect(el.shadowRoot!.querySelector(".logout")).toBeNull(); // no session chrome
    expect(el.shadowRoot!.querySelector("header")).toBeNull(); // header gone entirely
    expect(el.shadowRoot!.querySelector("slot:not([name])")).not.toBeNull(); // body slot stays
  });
});

it("keeps the language chooser on a kitchen display, at the top right on its own, above the body", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    kiosk: true,
    loadLocales: async () => [{ code: "en-GB", label: "English" }],
  });
  expect(el.shadowRoot!.querySelector("header")).toBeNull();
  const chooser = el.shadowRoot!.querySelector("wt-language-chooser")!;
  expect(chooser).not.toBeNull();
  const own = chooser.getBoundingClientRect();
  const shell = el.getBoundingClientRect();
  const region = el.shadowRoot!.querySelector(".region")!.getBoundingClientRect();
  expect(own.bottom).toBeLessThanOrEqual(region.top);
  expect(own.top - shell.top).toBeLessThanOrEqual(32);
  expect(shell.right - own.right).toBeLessThanOrEqual(32);
  expect(own.left).toBeGreaterThan(shell.left + shell.width / 2);
});

it("keeps the theme chooser beside the language chooser on a kitchen display, at the top right", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    kiosk: true,
    loadLocales: async () => [{ code: "en-GB", label: "English" }],
  });
  expect(el.shadowRoot!.querySelector("header")).toBeNull();
  const theme = el.shadowRoot!.querySelector(".language-corner > wt-theme-chooser")!;
  expect(theme).not.toBeNull();
  expect(theme.nextElementSibling?.localName).toBe("wt-language-chooser");
  await (theme as LitElement).updateComplete;
  const own = theme.getBoundingClientRect();
  const language = theme.nextElementSibling!.getBoundingClientRect();
  const shell = el.getBoundingClientRect();
  const region = el.shadowRoot!.querySelector(".region")!.getBoundingClientRect();
  expect(own.width).toBeGreaterThan(0);
  expect(own.bottom).toBeLessThanOrEqual(region.top);
  expect(own.top - shell.top).toBeLessThanOrEqual(32);
  expect(own.right).toBeLessThanOrEqual(language.left);
  expect(own.left).toBeGreaterThan(shell.left + shell.width / 2);
});

it("the KDS form factor keeps operator controls out and retains its language chooser", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "kds",
    operatorName: "Ana",
    loadLocales: async () => [{ code: "en-GB", label: "English" }],
  });
  expect(el.shadowRoot!.querySelector("header")).toBeNull();
  expect(el.shadowRoot!.querySelector(".tab")).toBeNull();
  expect(el.shadowRoot!.querySelector(".logout")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-language-chooser")).not.toBeNull();
});

describe("the notices slot", () => {
  async function withNotices(props: Partial<TillShell>) {
    const { el } = await mountWidget<TillShell>("till-shell", { operatorName: "Ana", ...props });
    const child = document.createElement("div");
    child.slot = "notices";
    child.style.blockSize = "20px";
    child.textContent = "A notice";
    el.appendChild(child);
    await el.updateComplete;
    return { el, child };
  }

  it.each(["till", "phone-portrait"] as const)(
    "puts the notices above the service screen on a %s",
    async (formFactor) => {
      const { el, child } = await withNotices({ formFactor, activeScreen: "floor" });
      const slot = child.assignedSlot;
      expect(slot).not.toBeNull();
      expect(slot!.parentElement?.classList.contains("shell")).toBe(true);
      const region = el.shadowRoot!.querySelector(".region")!.getBoundingClientRect();
      const box = child.getBoundingClientRect();
      expect(box.height).toBeGreaterThan(0);
      expect(box.bottom).toBeLessThanOrEqual(region.top);
    },
  );

  // Pins: a kiosk or kitchen display already draws no slot for notices.
  it.each([
    ["a kiosk", { kiosk: true }],
    ["a kitchen display", { formFactor: "kds" }],
  ] as const)("has no notices slot on %s (pin)", async (_name, props) => {
    const { child } = await withNotices(props as Partial<TillShell>);
    expect(child.assignedSlot).toBeNull();
  });
});

it.each([false, true])(
  "offers device choice on a paired kitchen display only when available=%s",
  async (canChooseDevice) => {
    const { el } = await mountWidget<TillShell>("till-shell", {
      kiosk: true,
      canChooseDevice,
      loadLocales: async () => [{ code: "en-GB", label: "English" }],
    });
    const button = el.shadowRoot!.querySelector<HTMLElement>("[data-switch-device]");
    expect(button !== null).toBe(canChooseDevice);
    if (canChooseDevice) {
      const chosen = vi.fn();
      el.addEventListener("switch-device", chosen);
      await userEvent.click(button!);
      expect(chosen).toHaveBeenCalledOnce();
    }
  },
);

it.each([
  ["working", "break-start"],
  ["on_break", "break-end"],
  ["out", "in"],
] as const)("shows and runs the %s clock action from More", async (state, expected) => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    operatorName: "Ana",
    clockAvailable: true,
    clockState: {
      personId: "ana",
      businessDay: "2026-10-14",
      state,
      lastEntryId: "entry",
      firstClockIn: false,
      shiftStart: null,
      breakStart: null,
    },
  });
  const more = await openTillMore(el);
  expect(more.querySelector("[data-clock-state]")).toBeNull();
  if (state === "out") {
    const row = more.querySelector(".floor-clock-actions")!;
    const button = row.querySelector("wt-button")!;
    expect(button.textContent?.trim()).toBe(t("clock.in"));
    const style = getComputedStyle(row);
    expect(button.getBoundingClientRect().width).toBeCloseTo(
      row.getBoundingClientRect().width -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight),
      0,
    );
  }
  const acted = vi.fn();
  el.addEventListener("clock-action", acted);
  const action = more.querySelector<HTMLElement>(`[data-clock-action="${expected}"]`)!;
  await userEvent.click(action.shadowRoot!.querySelector("button")!);
  expect(acted).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { action: expected } }),
  );
  const hours = vi.fn();
  el.addEventListener("my-hours", hours);
  await openTillMore(el, "you");
  await userEvent.click(more.querySelector<HTMLElement>("button[data-my-hours]")!);
  expect(hours).toHaveBeenCalledOnce();
});

it.each(["till", "phone-portrait"] as const)(
  "opens Close drawer from More on a %s with a drawer",
  async (formFactor) => {
    const { el } = await mountWidget<TillShell>("till-shell", { formFactor, canCloseDrawer: true });
    const close = vi.fn();
    el.addEventListener("open-drawer-close", close);
    const more = await openTillMore(el, "bills");
    const row = more.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(".drawer-close")!;
    expect(row.label).toBe(t("floor.close_drawer"));
    await userEvent.click(row.shadowRoot!.querySelector("button")!);
    expect(close).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: { opener: more } }),
    );
    el.canCloseDrawer = false;
    await el.updateComplete;
    expect((await openTillMore(el)).querySelector(".drawer-close")).toBeNull();
  },
);

it.each([
  ["en-GB", "T4 unsent"],
  ["es-ES", "T4 sin enviar"],
] as const)("names the table shortcuts and marks the current table (%s)", async (locale, label) => {
  const before = currentLocale();
  setLocale(locale);
  try {
    const { el } = await mountHandheldFloor({
      barTables: [
        { tableId: "t4", name: "T4", unsent: true, current: false, held: false },
        { tableId: "t9", name: "T9", unsent: false, current: true, held: true },
      ],
    });
    const shortcuts = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-bar-table]")];
    expect(shortcuts.map((button) => button.textContent!.trim())).toEqual(["T4", "T9"]);
    expect(shortcuts[0]!.getAttribute("aria-label")).toBe(label);
    expect(shortcuts[0]!.hasAttribute("aria-current")).toBe(false);
    expect(shortcuts[1]!.hasAttribute("aria-label")).toBe(false);
    expect(shortcuts[1]!.getAttribute("aria-current")).toBe("true");
    const opened = vi.fn();
    el.addEventListener("open-bar-table", opened);
    await userEvent.click(shortcuts[1]!);
    expect(opened).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        bubbles: true,
        composed: true,
        detail: { tableId: "t9", held: true },
      }),
    );
  } finally {
    setLocale(before);
  }
});

it.each(["light", "dark"] as const)(
  "dims the unavailable shortcut's pencil with its label in %s",
  async (theme) => {
    const { el } = await mountHandheldFloor(
      {
        barTables: [{ tableId: "t4", name: "T4", unsent: true, current: false, held: false }],
      },
      theme,
    );
    const shortcut = el.shadowRoot!.querySelector<HTMLButtonElement>('[data-bar-table="t4"]')!;
    const pencil = shortcut.querySelector("wt-icon")!;
    await pencil.updateComplete;
    const shape = pencil.shadowRoot!.querySelector("path")!;
    const enabledColor = getComputedStyle(shortcut).color;
    expect(getComputedStyle(shape).fill).toBe(enabledColor);

    el.tableShortcutsDisabled = true;
    await el.updateComplete;

    const disabledColor = getComputedStyle(shortcut).color;
    expect(disabledColor).not.toBe(enabledColor);
    expect(getComputedStyle(shape).fill).toBe(disabledColor);
  },
);

it.each(["en-GB", "es-ES"] as const)(
  "reports a transfer count from one status while More is open or closed (%s)",
  async (locale) => {
    const before = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        operatorName: "Ana",
        transferAvailable: true,
        transferCount: 2,
      });
      const status = el.shadowRoot!.querySelector("[data-test=department-transfers-status]")!;
      const more = await openTillMore(el);
      expect(more.contains(status)).toBe(false);
      expect(more.querySelector("wt-count-badge")!.count).toBe(2);
      const trigger = more.shadowRoot!.querySelector("button")!;
      expect(trigger.getAttribute("aria-label")).toBe(
        t("shell.more_transfers").replace("{n}", "2"),
      );
      expect(status.textContent).toBe(t("department_transfer.open").replace("{count}", "2"));
      el.transferCount = 1;
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-test=department-transfers-status]")).toBe(status);
      expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
      expect(more.querySelector("wt-count-badge")!.count).toBe(1);
      await more.updateComplete;
      expect(trigger.getAttribute("aria-label")).toBe(t("shell.more_transfers_one"));
      await userEvent.keyboard("{Escape}");
      el.transferCount = 0;
      await el.updateComplete;
      expect(more.querySelector("wt-count-badge")).toBeNull();
      await more.updateComplete;
      expect(trigger.getAttribute("aria-label")).toBe(t("shell.more"));
      expect(status.textContent).toBe(t("department_transfer.open").replace("{count}", "0"));
    } finally {
      setLocale(before);
    }
  },
);

it("More shows the hours waiting for approval and opens them", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    operatorName: "Ana",
    hoursApprovalCount: 2,
  });
  const more = await openTillMore(el);
  const entry = more.querySelector<HTMLElement>("[data-floor-approval]")!;
  expect(entry.getAttribute("aria-label")).toBe(`${t("floor.hours_to_approve")} 2`);
  const opened = vi.fn();
  el.addEventListener("hours-approval", opened);
  await userEvent.click(entry);
  expect(opened).toHaveBeenCalledOnce();
});

it("aligns Dashboard, Help and the device chevron in the phone menu", async () => {
  const width = innerWidth;
  const height = innerHeight;
  await page.viewport(390, 720);
  try {
    const { el } = await mountWidget<TillShell>("till-shell", {
      activeScreen: "counter",
      formFactor: "phone-portrait",
      operatorName: "Ana",
      dashboardHref: "https://serving.example.test/",
    });
    const menu = await openTillMore(el);
    const dashboard = menu.querySelector('wt-icon[name="open-in-new"]')!;
    const helpButton = menu.querySelector("wt-help-switch")!.shadowRoot!.querySelector("button")!;
    const help = helpButton.querySelector("wt-icon")!;
    const chevron = menu.querySelector('[data-floor-layer-link="phone"] wt-icon')!;
    const bounds = [dashboard, help, chevron].map((icon) => icon.getBoundingClientRect());
    const [dashboardMark, helpMark, deviceMark] = bounds;
    const centre = (mark: DOMRect) => mark.x + mark.width / 2;
    expect(dashboardMark!.width).toBe(helpMark!.width);
    expect(centre(dashboardMark!)).toBeCloseTo(centre(deviceMark!), 0);
    expect(centre(helpMark!)).toBeCloseTo(centre(deviceMark!), 0);
    expect(helpButton.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  } finally {
    await page.viewport(width, height);
  }
});

it.each([
  ["en-GB", "Dashboard", "{label} (opens in a new tab)"],
  ["es-ES", "Panel", NEW_TAB_LINK_LABELS.es],
  ["ca-ES", "Tauler", NEW_TAB_LINK_LABELS.ca],
  ["ca-ES-valencia", "Tauler", NEW_TAB_LINK_LABELS.valencia],
  ["gl-ES", "Panel", NEW_TAB_LINK_LABELS.gl],
])("offers one new-tab link to Dashboard in %s", async (locale, label, announcement) => {
  const before = currentLocale();
  setLocale(locale);
  try {
    const href = "https://serving.example.test/";
    const { el } = await mountWidget<TillShell>("till-shell", {
      operatorName: "Ana",
      dashboardHref: href,
    });
    const menu = await openTillMore(el);
    const links = Array.from(menu.querySelectorAll(`a[href="${href}"]`));
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName(announcement.replace("{label}", label));
    expect(links[0]!.querySelector("wt-menu-row")).toHaveAttribute("label", label);
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(links[0]).toHaveAttribute("rel", "noopener");
    expect(await namedIcons(links[0]!)).toEqual([["open-in-new", null, null]]);
  } finally {
    setLocale(before);
  }
});

it("keeps the sheet usable after leaving and returning to the page", async () => {
  const { el, host } = await mountWidget<TillShell>("till-shell", { loadLocales });
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const observe = vi.spyOn(ResizeObserver.prototype, "observe");
  try {
    el.operatorName = "Beatriz";
    el.remove();
    await el.updateComplete;
    expect(observe.mock.calls).toHaveLength(0);
    host.append(el);
    await el.updateComplete;
    const more = await openTillMore(el, "phone");
    expect(more.querySelector("[data-test=theme-row]")).not.toBeNull();
  } finally {
    observe.mockRestore();
  }
});

it.each(["en-GB", "es-ES"] as const)(
  "counts open Check your times questions on the name and My hours, never on More (%s)",
  async (locale) => {
    const before = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<TillShell>("till-shell", {
        operatorName: "Ana",
        clockAvailable: true,
        affordances: ["schedule"],
        checkTimesCount: 2,
        modeBadge: {
          label: t("mode.demo"),
          content: html`<wt-lozenge data-mode>${t("mode.demo")}</wt-lozenge>`,
        },
        clockState: {
          personId: "ana",
          businessDay: "2026-10-14",
          state: "working",
          lastEntryId: "entry",
          firstClockIn: false,
          shiftStart: null,
          breakStart: null,
        },
      });
      const more = await openTillMore(el);
      expect(more.shadowRoot!.querySelector("wt-count-badge")).toBeNull();
      expect(more.querySelector("wt-count-badge[slot=badge]")).toBeNull();
      expect(more.shadowRoot!.querySelector("button")!.getAttribute("aria-label")).toBe(
        t("shell.more"),
      );
      const time = more.querySelector<HTMLElement>('[data-floor-layer-link="you"]')!;
      expect(time).toBeInstanceOf(HTMLButtonElement);
      await expect
        .element(page.elementLocator(time), { timeout: 1_000 })
        .toHaveAccessibleName(
          `Ana, ${t("mode.demo")}, ${t("clock.working")}, ${t("hours.mine")} 2`,
        );
      const timeBadge = time.querySelector("wt-count-badge")!;
      expect([timeBadge.tone, timeBadge.count]).toEqual(["warning", 2]);
      await userEvent.click(time);
      await more.updateComplete;
      const hours = more.querySelector<HTMLButtonElement>("button[data-my-hours]")!;
      expect(hours.getAttribute("aria-label")).toBe(`${t("hours.mine")} 2`);
      const hoursBadge = hours.querySelector("wt-count-badge")!;
      expect([hoursBadge.tone, hoursBadge.count]).toEqual(["warning", 2]);
      expect(more.querySelector(".schedule wt-count-badge")).toBeNull();
      el.checkTimesCount = 0;
      await el.updateComplete;
      expect(more.querySelector("wt-count-badge")).toBeNull();
      const plain = more.querySelector("[data-my-hours]")!;
      expect(plain).toBe(hours);
      expect(plain.hasAttribute("aria-label")).toBe(false);
      await expect.element(page.elementLocator(plain)).toHaveAccessibleName(t("hours.mine"));
      await userEvent.click(more.querySelector<HTMLElement>("[data-floor-layer-back]")!);
      await more.updateComplete;
      const link = more.querySelector('[data-floor-layer-link="you"]')!;
      expect(link.matches(":focus")).toBe(true);
      expect(link.hasAttribute("aria-label")).toBe(false);
      expect(link.querySelector("wt-count-badge")).toBeNull();
    } finally {
      setLocale(before);
    }
  },
);

it("lines up the name's count with My hours' count, the same gap before the same chevron", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    operatorName: "Ana",
    clockAvailable: true,
    affordances: ["schedule"],
    checkTimesCount: 2,
  });
  const more = await openTillMore(el);
  const time = more.querySelector<HTMLElement>('[data-floor-layer-link="you"]')!;
  const timeBadge = time.querySelector("wt-count-badge")!.getBoundingClientRect();
  const timeChevron = time.querySelector('wt-icon[name="chevron-right"]')!.getBoundingClientRect();
  await userEvent.click(time);
  await more.updateComplete;
  const hours = more.querySelector<HTMLButtonElement>("button[data-my-hours]")!;
  const hoursBadge = hours.querySelector("wt-count-badge")!.getBoundingClientRect();
  const hoursChevron = hours
    .querySelector("wt-menu-row")!
    .shadowRoot!.querySelector('[part="chevron"]')!
    .getBoundingClientRect();
  expect({
    gap: timeChevron.left - timeBadge.right,
    badgeRight: timeBadge.right,
    chevronRight: timeChevron.right,
  }).toEqual({
    gap: hoursChevron.left - hoursBadge.right,
    badgeRight: hoursBadge.right,
    chevronRight: hoursChevron.right,
  });
});

it("opens You and counts My hours when My schedule is unavailable", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    operatorName: "Ana",
    clockAvailable: true,
    checkTimesCount: 1,
  });
  const more = await openTillMore(el);
  const opener = more.querySelector<HTMLButtonElement>('[data-floor-layer-link="you"]')!;
  expect(opener?.querySelector("wt-count-badge")?.count).toBe(1);
  expect(more.querySelector("[data-my-hours]")).toBeNull();
  await userEvent.click(opener);
  expect(more.querySelector(".schedule")).toBeNull();
  const hours = more.querySelector<HTMLButtonElement>("button[data-my-hours]")!;
  expect(hours.getAttribute("aria-label")).toBe(`${t("hours.mine")} 1`);
  expect(hours.querySelector("wt-count-badge")!.count).toBe(1);
  expect(more.querySelectorAll("wt-count-badge")).toHaveLength(1);
  const opened = vi.fn();
  el.addEventListener("my-hours", opened);
  el.hoursBusy = true;
  await el.updateComplete;
  const busy = more.querySelector<HTMLButtonElement>("button[data-my-hours]")!;
  expect(busy).toBe(hours);
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  busy.click();
  expect(opened).not.toHaveBeenCalled();
  el.hoursBusy = false;
  await el.updateComplete;
  await userEvent.click(hours);
  expect(opened).toHaveBeenCalledOnce();
});

it("keeps My hours focused while its count arrives and goes, and while it waits on a clock action", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    operatorName: "Ana",
    clockAvailable: true,
    checkTimesCount: 0,
  });
  const more = await openTillMore(el, "you");
  const plain = page.getByRole("button", { name: t("hours.mine"), exact: true });
  await expect.element(plain).toBeVisible();
  (plain.element() as HTMLElement).focus();
  el.checkTimesCount = 1;
  const counted = page.getByRole("button", { name: `${t("hours.mine")} 1`, exact: true });
  await expect.poll(() => counted.query()?.matches(":focus"), { timeout: 1_000 }).toBe(true);
  el.hoursBusy = true;
  await el.updateComplete;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  expect(counted.element().matches(":focus")).toBe(true);
  expect(counted.element().getAttribute("aria-disabled")).toBe("true");
  el.hoursBusy = false;
  el.checkTimesCount = 0;
  await el.updateComplete;
  await expect.poll(() => plain.query()?.matches(":focus"), { timeout: 1_000 }).toBe(true);
  expect(more.querySelectorAll("[data-my-hours]")).toHaveLength(1);
});

it("fades My hours as Clock in fades while a clock action is being sent", async () => {
  const { el } = await mountWidget<TillShell>("till-shell", {
    operatorName: "Ana",
    clockAvailable: true,
    clockBusy: true,
    hoursBusy: true,
    clockState: {
      personId: "ana",
      businessDay: "2026-10-14",
      state: "out",
      lastEntryId: "entry",
      firstClockIn: false,
      shiftStart: null,
      breakStart: null,
    },
  });
  const more = await openTillMore(el);
  const look = (row: Element) => {
    const label = row.shadowRoot!.querySelector(
      row.localName === "wt-button" ? "button" : ".label",
    )!;
    let opacity = 1;
    for (let node: Element | null = label; node && node !== more;) {
      opacity *= Number(getComputedStyle(node).opacity);
      node =
        node.parentElement ??
        ((node.getRootNode() as ShadowRoot).host as Element | undefined) ??
        null;
    }
    return { opacity, color: getComputedStyle(label).color };
  };
  const clockIn = more.querySelector('wt-button[data-clock-action="in"]')!;
  const clockLook = look(clockIn);
  expect(clockLook.opacity).toBeLessThan(1);
  await openTillMore(el, "you");
  const hours = more.querySelector("button[data-my-hours] wt-menu-row")!;
  expect(look(hours)).toEqual(clockLook);
});
