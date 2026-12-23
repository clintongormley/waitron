import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { MenuState } from "../api/client.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillMenuSwitcher } from "./menu-switcher.js";
import {
  menuBox,
  menuBoxIsOpen,
  menuBoxName,
  menuBoxPanel,
  menuBoxRows,
  menuBoxTrigger,
  openMenuBox,
} from "./menu-switcher.test-helpers.js";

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

function text(node: Element | null | undefined): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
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
    await menuBox(el).updateComplete;
    expect(getComputedStyle(el.shadowRoot!.querySelector("[data-menu-box-name]")!).fontSize).toBe(
      "16px",
    );
    expect(menuBoxName(el)).toBe("Bar menu");
    expect(text(el.shadowRoot!.querySelector('[slot="trigger"]'))).toBe("Bar menu");
    expect(menuBoxTrigger(el).getAttribute("aria-label")).toBe("Menu: Bar menu");
    expect(menuBox(el).hasAttribute("opens-below")).toBe(true);
    expect(menuBox(el).hasAttribute("stays-below")).toBe(true);
    expect(menuBox(el).hasAttribute("starts-at-top")).toBe(true);
    expect(menuBox(el).hasAttribute("fit-trigger")).toBe(true);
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
    await menuBox(el).updateComplete;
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
    expect(menuBoxName(el)).toBe("Menu");
  });

  it("opens one menu to Now and Next above its row, with no For line", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: barService,
    });
    await openMenuBox(el);
    const period = el.shadowRoot!.querySelector("dl")!;
    expect(
      [...period.querySelectorAll("dt")].map((term) => [
        text(term),
        text(term.nextElementSibling),
        text(term.nextElementSibling!.querySelector("strong")),
      ]),
    ).toEqual([
      ["Now", "Bar until 13:00", "Bar"],
      ["Next", "Lunch 13:00–16:30", "Lunch"],
    ]);
    expect(menuBoxRows(el).map(text)).toEqual(["Bar menu"]);
    expect(el.shadowRoot!.querySelector("[data-menu-audience]")).toBeNull();
    expect(
      period.compareDocumentPosition(menuBoxRows(el)[0]!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("ticks the chosen menu with the frame's 18 check, 16 in, its name 50 in", async () => {
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: twoMenus,
      selectedId: "cat-lunch",
      service: barService,
    });
    await openMenuBox(el);
    for (const row of menuBoxRows(el)) {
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
    await openMenuBox(el);
    const [now, next] = [...el.shadowRoot!.querySelectorAll("dd")].map((value) =>
      value.getBoundingClientRect(),
    );
    expect(now!.height).toBeCloseTo(20.25, 1);
    expect(next!.top - now!.top).toBeCloseTo(26.25, 0);
    // Within a pixel: CI's fonts drew 130.5 where a Mac draws 131.
    expect(Math.abs(menuBoxPanel(el).getBoundingClientRect().height - 131)).toBeLessThanOrEqual(1);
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
    await openMenuBox(el);
    expect(
      menuBoxRows(el).map((row) => [
        text(row.querySelector("[data-menu-row-name]")),
        text(row.querySelector("[data-menu-audience]")),
        row.getAttribute("aria-checked"),
      ]),
    ).toEqual([
      ["Lunch menu", "For guests", "true"],
      ["Staff meals", "For staff", "false"],
    ]);
    const [ticked, other] = menuBoxRows(el);
    expect(getComputedStyle(ticked!.querySelector("[data-menu-row-name]")!).fontSize).toBe("16px");
    expect(getComputedStyle(ticked!.querySelector("[data-menu-audience]")!).fontSize).toBe("14px");
    expect(getComputedStyle(el.shadowRoot!.querySelector(".when dt")!).fontSize).toBe("12px");
    expect(getComputedStyle(el.shadowRoot!.querySelector(".when dd")!).fontSize).toBe("14px");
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
    await openMenuBox(el);
    const menu = el.shadowRoot!.querySelector('[role="menu"]')!;
    const period = el.shadowRoot!.querySelector("dl")!;
    expect(menu.getAttribute("aria-label")).toBe("Menu");
    expect(period.id).not.toBe("");
    expect(menu.getAttribute("aria-describedby")).toBe(period.id);
    expect(el.shadowRoot!.activeElement).toBe(
      menuBoxRows(el).find((row) => row.getAttribute("aria-checked") === "true"),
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
    expect(menuBoxName(el)).toBe("No menu on");
    expect(menuBoxTrigger(el).getAttribute("aria-label")).toBe("Menu: No menu on");
    await openMenuBox(el);
    const period = el.shadowRoot!.querySelector("dl")!;
    expect(text(period)).toBe("Now Closed no period on Next Dinner 20:00–23:30");
    expect(el.shadowRoot!.querySelector('[role="menu"]')).toBeNull();
    expect(menuBoxRows(el)).toHaveLength(0);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(period));
  });

  it("lists no menu while the department is closed, whatever the menus say", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: barMenu,
      selectedId: "cat-bar",
      service: closedService,
    });
    expect(menuBoxName(el)).toBe("No menu on");
    await openMenuBox(el);
    expect(menuBoxRows(el)).toHaveLength(0);
  });

  it("lists only this order's exception alongside the actual closed hours", async () => {
    setLocale("en-GB");
    const dinner = { ...barMenu[0]!, closedOrderKey: "tonight" };
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: [dinner, ...twoMenus],
      selectedId: dinner.id,
      service: {
        ...closedService,
        closedOrder: { occurrenceKey: "tonight", mainMenuId: dinner.id, menuIds: [dinner.id] },
      },
    });
    expect(menuBoxName(el)).toBe("Bar menu");
    await openMenuBox(el);
    expect(text(el.shadowRoot!.querySelector("dl"))).toBe(
      "Now Closed no period on Next Dinner 20:00–23:30",
    );
    expect(menuBoxRows(el)).toHaveLength(1);
    el.service = closedService;
    await el.updateComplete;
    expect(menuBoxName(el)).toBe("No menu on");
  });

  it("lists an ended menu still offered after the menus on now, with its until, its name alone when chosen", async () => {
    setLocale("en-GB");
    const lunch = {
      id: "cat-ended",
      name: "Lunch",
      isDefault: false,
      orderable: true,
      audience: "customer" as const,
      until: new Date(2026, 11, 6, 16, 0).toISOString(),
    };
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: [lunch, ...barMenu],
      selectedId: "cat-ended",
      service: barService,
    });
    expect(menuBoxName(el)).toBe("Lunch");
    await openMenuBox(el);
    expect(menuBoxRows(el).map((row) => text(row.querySelector("[data-menu-row-name]")))).toEqual([
      "Bar menu",
      "Lunch, until 16:00",
    ]);
  });

  it("lists only the ended menus still offered while no period is running", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: [
        ...barMenu,
        {
          id: "cat-ended",
          name: "Comida",
          isDefault: false,
          orderable: true,
          audience: "customer" as const,
          until: new Date(2026, 11, 6, 16, 30).toISOString(),
        },
      ],
      selectedId: "cat-ended",
      service: closedService,
    });
    expect(menuBoxName(el)).toBe("Comida");
    await openMenuBox(el);
    expect(menuBoxRows(el).map((row) => text(row.querySelector("[data-menu-row-name]")))).toEqual([
      "Comida, hasta las 16:30",
    ]);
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

    await openMenuBox(el);
    await userEvent.click(menuBoxRows(el)[0]!);
    await vi.waitFor(() => expect(menuBoxIsOpen(el)).toBe(false));
    expect(events).toHaveLength(0);

    await openMenuBox(el);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await vi.waitFor(() => expect(menuBoxIsOpen(el)).toBe(false));
    expect(events.map(({ detail }) => detail)).toEqual([{ id: "cat-staff" }]);
    expect(events[0]!.bubbles).toBe(true);
    expect(events[0]!.composed).toBe(true);
    expect(menuBoxName(el)).toBe("Lunch menu");

    el.selectedId = "cat-staff";
    await el.updateComplete;
    expect(menuBoxName(el)).toBe("Staff meals");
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
    await openMenuBox(el);
    await vi.waitFor(() => expect(own).toEqual([true]));
    expect(menuBox(el).hasAttribute("data-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(own).toEqual([true, false]));
    expect(menuBox(el).hasAttribute("data-open")).toBe(false);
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
    await openMenuBox(el);
    outer.scrollTop = 20;
    await vi.waitFor(() => expect(menuBoxIsOpen(el)).toBe(false));
  });

  it("uses the Spanish catalogue's words", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<TillMenuSwitcher>("till-menu-switcher", {
      menus: twoMenus,
      selectedId: "cat-lunch",
      service: barService,
    });
    expect(menuBoxTrigger(el).getAttribute("aria-label")).toBe(
      `${es["menu.switcher"]}: Lunch menu`,
    );
    await openMenuBox(el);
    expect(text(el.shadowRoot!.querySelector("dl"))).toBe(
      [
        es["menu.period_now"],
        "Bar",
        es["menu.period_until"].replace("{time}", "13:00"),
        es["menu.period_next"],
        "Lunch",
        "13:00–16:30",
      ].join(" "),
    );
    expect(el.shadowRoot!.querySelector('[role="menu"]')!.getAttribute("aria-label")).toBe(
      es["menu.switcher"],
    );
    expect(menuBoxRows(el).map((row) => text(row.querySelector("[data-menu-audience]")))).toEqual([
      es["menu.for_guests"],
      es["menu.for_staff"],
    ]);
    el.selectedId = "";
    await el.updateComplete;
    expect(menuBoxName(el)).toBe(es["menu.switcher"]);
    el.service = closedService;
    await el.updateComplete;
    expect(menuBoxName(el)).toBe(es["menu.none_on"]);
    for (const key of [
      "menu.switcher",
      "menu.none_on",
      "menu.period_now",
      "menu.period_next",
      "menu.period_until",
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
    expect(menuBoxName(el)).toBe(es["menu.switcher"]);
  });
});
