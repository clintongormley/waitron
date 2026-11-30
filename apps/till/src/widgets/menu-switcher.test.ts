import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { MenuState } from "../api/client.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillMenuSwitcher } from "./menu-switcher.js";

const twoMenus = [
  {
    id: "cat-staff",
    name: "Staff meals",
    isDefault: false,
    orderable: true,
    audience: "staff" as const,
  },
  {
    id: "cat-lunch",
    name: "Lunch menu",
    isDefault: true,
    orderable: true,
    audience: "customer" as const,
  },
];

const barMenu = [
  {
    id: "cat-bar",
    name: "Bar menu",
    isDefault: true,
    orderable: true,
    audience: "customer" as const,
  },
];

const barService: MenuState["service"] = {
  open: true,
  zoneOpen: true,
  periodName: "Bar",
  periodOccurrenceKey: "bar-2026-11-30",
  nextPeriod: { name: "Lunch", startsAt: "13:00", endsAt: "16:30" },
  closedZoneName: null,
  keepOpen: { periodId: "bar", periodName: "Bar", endsAt: "13:00", running: true },
};

const closedService: MenuState["service"] = {
  open: false,
  zoneOpen: true,
  periodName: null,
  periodOccurrenceKey: null,
  nextPeriod: { name: "Dinner", startsAt: "20:00", endsAt: "23:30" },
  closedZoneName: null,
  keepOpen: null,
};

function dropdown(el: TillMenuSwitcher) {
  return el.shadowRoot!.querySelector("wt-row-actions")!;
}

function trigger(el: TillMenuSwitcher): HTMLButtonElement {
  return dropdown(el).shadowRoot!.querySelector<HTMLButtonElement>("button[part=trigger]")!;
}

function popup(el: TillMenuSwitcher): HTMLElement {
  return dropdown(el).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
}

function rows(el: TillMenuSwitcher): HTMLElement[] {
  return [...el.shadowRoot!.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
}

function text(node: Element | null | undefined): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

async function open(el: TillMenuSwitcher): Promise<void> {
  await dropdown(el).updateComplete;
  await userEvent.click(trigger(el));
  await vi.waitFor(() => expect(popup(el).matches(":popover-open")).toBe(true));
}

const previous = currentLocale();
afterEach(() => {
  setLocale(previous);
  cleanupWidgets();
});

describe("till-menu-switcher", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-menu-switcher")).toBe(TillMenuSwitcher);
  });

  it("draws the box with the one menu's name and no count", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: barService,
    });
    await dropdown(el).updateComplete;
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe("Bar menu");
    expect(text(el.shadowRoot!.querySelector('[slot="trigger"]'))).toBe("Bar menu");
    expect(trigger(el).getAttribute("aria-label")).toBe("Menu: Bar menu");
    expect(dropdown(el).hasAttribute("opens-below")).toBe(true);
    expect(dropdown(el).hasAttribute("stays-below")).toBe(true);
    expect(dropdown(el).hasAttribute("starts-at-top")).toBe(true);
    expect(dropdown(el).hasAttribute("fit-trigger")).toBe(true);
    const chevron = el.shadowRoot!.querySelector<HTMLElement>(".dropdown-box-chevron")!;
    expect(chevron.getAttribute("name")).toBe("dropdown-chevron");
    expect(chevron.shadowRoot!.querySelector("svg path")).not.toBeNull();
  });

  it("draws the frame's chevron: about 12 wide in a 20 square", async () => {
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: barService,
    });
    await dropdown(el).updateComplete;
    const chevron = el.shadowRoot!.querySelector<HTMLElement>('[slot="trigger"] wt-icon')!;
    const square = chevron.getBoundingClientRect();
    expect([square.width, square.height]).toEqual([20, 20]);
    const drawn = chevron.shadowRoot!.querySelector("path")!.getBBox();
    expect((drawn.width * square.width) / 16).toBeCloseTo(11.8, 0);
  });

  it("reads Menu while menus are on and none is chosen yet", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: twoMenus,
      selectedId: "",
      service: barService,
    });
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe("Menu");
  });

  it("opens one menu to Now and Next above its row, with no For line", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: barService,
    });
    await open(el);
    const period = el.shadowRoot!.querySelector("dl")!;
    expect(
      [...period.querySelectorAll("dt")].map((term) => [
        text(term),
        text(term.nextElementSibling),
        text(term.nextElementSibling!.querySelector("strong")),
      ]),
    ).toEqual([
      ["Now", "Bar until 13:00", "Bar"],
      ["Next", "Lunch 13:00 to 16:30", "Lunch"],
    ]);
    expect(rows(el).map(text)).toEqual(["Bar menu"]);
    expect(el.shadowRoot!.querySelector("[data-menu-audience]")).toBeNull();
    expect(
      period.compareDocumentPosition(rows(el)[0]!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("ticks the chosen menu with the frame's 18 check, 16 in, its name 50 in", async () => {
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: twoMenus,
      selectedId: "cat-lunch",
      service: barService,
    });
    await open(el);
    for (const row of rows(el)) {
      const edge = row.getBoundingClientRect().left;
      const tick = row.querySelector<HTMLElement>("[data-row-check]")!;
      const square = tick.getBoundingClientRect();
      expect(tick.getAttribute("name")).toBe("choice-check");
      expect([square.width, square.height, square.left - edge]).toEqual([18, 18, 16]);
      const name = row.querySelector("[data-menu-row-name]")!.getBoundingClientRect();
      expect(name.left - edge).toBe(50);
    }
  });

  it("sets Now and Next 6 apart at the frame's line height, a one-menu panel 131 tall", async () => {
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: barService,
    });
    await open(el);
    const [now, next] = [...el.shadowRoot!.querySelectorAll("dd")].map((value) =>
      value.getBoundingClientRect(),
    );
    // The frame's 15 px text at its 1.35 line height (20.25), and 6 between the rows.
    expect(now!.height).toBeCloseTo(20.25, 1);
    expect(next!.top - now!.top).toBeCloseTo(26.25, 0);
    expect(popup(el).getBoundingClientRect().height).toBeCloseTo(131, 0);
  });

  it("lists only menus on now, guests first, each with its For line, and ticks the chosen one", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: [
        ...twoMenus,
        { id: "past", name: "Breakfast", isDefault: false, orderable: false, audience: "customer" },
      ],
      selectedId: "cat-lunch",
      service: barService,
    });
    await open(el);
    expect(
      rows(el).map((row) => [
        text(row.querySelector("[data-menu-row-name]")),
        text(row.querySelector("[data-menu-audience]")),
        row.getAttribute("aria-checked"),
      ]),
    ).toEqual([
      ["Lunch menu", "For guests", "true"],
      ["Staff meals", "For staff", "false"],
    ]);
    const [ticked, other] = rows(el);
    expect(getComputedStyle(ticked!).backgroundColor).not.toBe(
      getComputedStyle(other!).backgroundColor,
    );
    expect(getComputedStyle(ticked!.querySelector("[data-row-check]")!).visibility).toBe("visible");
    expect(getComputedStyle(other!.querySelector("[data-row-check]")!).visibility).toBe("hidden");
  });

  it("describes the menu by the Now and Next list and focuses the ticked row", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: twoMenus,
      selectedId: "cat-staff",
      service: barService,
    });
    await open(el);
    const menu = el.shadowRoot!.querySelector('[role="menu"]')!;
    const period = el.shadowRoot!.querySelector("dl")!;
    expect(menu.getAttribute("aria-label")).toBe("Menu");
    expect(period.id).not.toBe("");
    expect(menu.getAttribute("aria-describedby")).toBe(period.id);
    expect(el.shadowRoot!.activeElement).toBe(
      rows(el).find((row) => row.getAttribute("aria-checked") === "true"),
    );
    expect(text(el.shadowRoot!.activeElement)).toContain("Staff meals");
  });

  it("reads No menu on and opens to Now and Next only, with focus on the list", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: [
        { id: "past", name: "Breakfast", isDefault: false, orderable: false, audience: "customer" },
      ],
      selectedId: "",
      service: closedService,
    });
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe("No menu on");
    expect(trigger(el).getAttribute("aria-label")).toBe("Menu: No menu on");
    await open(el);
    const period = el.shadowRoot!.querySelector("dl")!;
    expect(text(period)).toBe("Now Closed no period on Next Dinner 20:00 to 23:30");
    expect(el.shadowRoot!.querySelector('[role="menu"]')).toBeNull();
    expect(rows(el)).toHaveLength(0);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(period));
  });

  it("lists no menu while the department is closed, whatever the menus say", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: closedService,
    });
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe("No menu on");
    await open(el);
    expect(rows(el)).toHaveLength(0);
  });

  it("sends menu-selected for another row and closes, and only closes on the ticked row", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: twoMenus,
      selectedId: "cat-lunch",
      service: barService,
    });
    const events: CustomEvent<{ id: string }>[] = [];
    host.addEventListener("menu-selected", (event) => {
      events.push(event as CustomEvent<{ id: string }>);
    });

    await open(el);
    await userEvent.click(rows(el)[0]!);
    await vi.waitFor(() => expect(popup(el).matches(":popover-open")).toBe(false));
    expect(events).toHaveLength(0);

    await open(el);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await vi.waitFor(() => expect(popup(el).matches(":popover-open")).toBe(false));
    expect(events.map(({ detail }) => detail)).toEqual([{ id: "cat-staff" }]);
    expect(events[0]!.bubbles).toBe(true);
    expect(events[0]!.composed).toBe(true);
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe("Lunch menu");

    el.selectedId = "cat-staff";
    await el.updateComplete;
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe("Staff meals");
  });

  it("sends its own open event and keeps the shared one inside", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: barService,
    });
    const own: boolean[] = [];
    const shared = vi.fn();
    host.addEventListener("menu-switcher-toggle", (event) =>
      own.push((event as CustomEvent<{ open: boolean }>).detail.open),
    );
    host.addEventListener("wt-row-actions-toggle", shared);
    await open(el);
    await vi.waitFor(() => expect(own).toEqual([true]));
    expect(dropdown(el).hasAttribute("data-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(own).toEqual([true, false]));
    expect(dropdown(el).hasAttribute("data-open")).toBe(false);
    expect(shared).not.toHaveBeenCalled();
  });

  it("closes when any box around it scrolls, not only the nearest one set to scroll", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: barService,
    });
    const outer = document.createElement("div");
    outer.style.cssText = "overflow: auto; block-size: 300px";
    const inner = document.createElement("div");
    inner.style.overflow = "auto";
    const below = document.createElement("div");
    below.style.blockSize = "1000px";
    host.append(outer);
    outer.append(inner, below);
    inner.append(el);
    await el.updateComplete;
    expect(inner.scrollHeight).toBe(inner.clientHeight);
    await open(el);
    outer.scrollTop = 20;
    await vi.waitFor(() => expect(popup(el).matches(":popover-open")).toBe(false));
  });

  it("uses the Spanish catalogue's words", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: twoMenus,
      selectedId: "cat-lunch",
      service: barService,
    });
    expect(trigger(el).getAttribute("aria-label")).toBe(`${es["menu.switcher"]}: Lunch menu`);
    await open(el);
    expect(text(el.shadowRoot!.querySelector("dl"))).toBe(
      [
        es["menu.period_now"],
        "Bar",
        es["menu.period_until"].replace("{time}", "13:00"),
        es["menu.period_next"],
        "Lunch",
        es["menu.period_span"].replace("{start}", "13:00").replace("{end}", "16:30"),
      ].join(" "),
    );
    expect(el.shadowRoot!.querySelector('[role="menu"]')!.getAttribute("aria-label")).toBe(
      es["menu.switcher"],
    );
    expect(rows(el).map((row) => text(row.querySelector("[data-menu-audience]")))).toEqual([
      es["menu.for_guests"],
      es["menu.for_staff"],
    ]);
    el.selectedId = "";
    await el.updateComplete;
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe(es["menu.switcher"]);
    el.service = closedService;
    await el.updateComplete;
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe(es["menu.none_on"]);
    for (const key of [
      "menu.switcher",
      "menu.none_on",
      "menu.period_now",
      "menu.period_next",
      "menu.period_until",
      "menu.period_span",
      "menu.for_guests",
      "menu.for_staff",
    ] as const)
      expect(es[key], key).not.toBe(en[key]);
  });

  it("follows the till language without being given new properties", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: twoMenus,
      selectedId: "",
      service: barService,
    });
    setLocale("es-ES");
    await el.updateComplete;
    expect(text(el.shadowRoot!.querySelector("[data-menu-box-name]"))).toBe(es["menu.switcher"]);
  });
});
