import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
  tokenColour,
} from "./test-helpers.js";
import { en, es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import type { StaffNotice } from "../api/device-session-api.js";
import "./notice-strip.js";
import type { TillNoticeStrip } from "./notice-strip.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

function notice(
  code: string,
  severity: StaffNotice["severity"],
  params: Record<string, unknown> = {},
): StaffNotice {
  return { owner: "core", key: code, code, severity, params };
}

const DISK = notice("storage.disk_full", "error");
const SPACE = notice("storage.space_low", "warning");
const UNSENT = notice("fiscal.records_unsent", "notice", { count: 3, held: 0 });
const CLOCK = notice("clock.unusable", "error");
const WAITING = notice("clock.unconfirmed", "error", { agreed: 0, cause: "start" });

const root = (el: TillNoticeStrip) => el.shadowRoot!;
const announce = (el: TillNoticeStrip) =>
  root(el).querySelector<HTMLElement>("[data-notice-announce]")!;
const strip = (el: TillNoticeStrip) => root(el).querySelector<HTMLElement>("[data-notice-strip]");
const button = (el: TillNoticeStrip) => root(el).querySelector<HTMLButtonElement>("button");
const list = (el: TillNoticeStrip) => root(el).querySelector<HTMLElement>("[data-notice-list]");
const flat = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

async function settle(el: TillNoticeStrip): Promise<void> {
  await el.updateComplete;
}

describe("till-notice-strip", () => {
  it("keeps a red warning visible and reviews the selected waiting order independently", async () => {
    const reviewed: string[] = [];
    const orders = ["Table 12", "Table 17", "Table 18"].map((table) => ({
      room: "Terrace",
      table,
      review: () => reviewed.push(table),
    }));
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [DISK, SPACE],
      orders,
    });
    const bar = () => root(el).querySelector<HTMLElement>("[data-order-strip]");
    expect(strip(el)?.querySelector('[data-notice-tone="error"]')).toBeVisible();
    expect(strip(el)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      bar()!.getBoundingClientRect().top,
    );
    expect(flat(bar())).toContain("Terrace · Table 12 · Order waiting");
    expect(flat(bar())).not.toContain("Table 17");
    expect(flat(bar()?.querySelector("[aria-hidden]") ?? null)).toBe("+2");
    await userEvent.click(bar()!.querySelector("button")!);
    expect(list(el)).toBeNull();
    const actions = bar()!.querySelectorAll("wt-button");
    expect(actions).toHaveLength(3);
    expect(flat(actions[1]!)).toBe("Review");
    await userEvent.click(actions[1]!);
    expect(reviewed).toEqual(["Table 17"]);
    el.orders = [orders[2]!];
    await settle(el);
    expect(flat(bar())).toContain("Table 18");
    expect(bar()!.querySelector("button")).toBeNull();
    el.orders = [];
    await settle(el);
    expect(bar()).toBeNull();
    expect(strip(el)).toBeVisible();
  });

  it("shows only the waiting table on a locked till", async () => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      orders: [{ table: "Table 12", review: () => {} }],
    });
    expect(flat(root(el).querySelector("[data-order-strip]"))).toContain("Table 12 is waiting");
  });

  it.each([
    ["en", "Drawer didn’t open", "Open drawer"],
    ["es", "El cajón no se abrió", "Abrir cajón"],
    ["ca-ES", "El calaix no s’ha obert", "Obre el calaix"],
    ["ca-ES-valencia", "El calaix no s’ha obert", "Obri el calaix"],
  ])(
    "offers a new drawer opening from its expiry notice in %s",
    async (locale, message, action) => {
      setLocale(locale);
      const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [notice("print_job.drawer_expired", "warning"), DISK],
        canOpenDrawer: true,
      });
      expect(flat(strip(el))).toContain(message);
      const open = root(el).querySelector<HTMLElement>("[data-open-drawer]")!;
      expect(flat(open)).toBe(action);
      expect(open.closest("button")).toBeNull();
      let requests = 0;
      el.addEventListener("till-open-drawer", () => requests++);
      await userEvent.click(open);
      expect(requests).toBe(1);
      expect(list(el)).toBeNull();
      await userEvent.click(button(el)!);
      expect(root(el).querySelectorAll("[data-open-drawer]")).toHaveLength(1);
    },
  );

  it("shows the drawer expiry without an action when the profile cannot open it", async () => {
    setLocale("en");
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [notice("print_job.drawer_expired", "warning")],
      canOpenDrawer: false,
    });
    expect(flat(strip(el))).toBe("Drawer didn’t open");
    expect(root(el).querySelector("[data-open-drawer]")).toBeNull();
  });

  it("draws nothing with no notices, and leaves the status region empty", async () => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", { notices: [] });
    expect(strip(el)).toBeNull();
    expect(button(el)).toBeNull();
    expect(el.getBoundingClientRect().height).toBe(0);
    expect(flat(announce(el))).toBe("");
    expect(announce(el).getAttribute("role")).toBe("status");
  });

  it("draws one red notice as a plain status line with its words and hint", async () => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", { notices: [DISK] });
    expect(button(el)).toBeNull();
    const line = root(el).querySelector<HTMLElement>("[data-notice-tone]")!;
    expect(line.dataset.noticeTone).toBe("error");
    expect(flat(line)).toBe(
      `${en["staff_notice.storage.disk_full"]} · ${en["staff_notice.tell_manager"]}`,
    );
    expect(flat(announce(el))).toBe(en["staff_notice.storage.disk_full"]);
  });

  it("makes several notices one closed button with the first notice's words and +N", async () => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [DISK, SPACE, UNSENT],
    });
    const control = button(el)!;
    expect(root(el).querySelectorAll("button")).toHaveLength(1);
    expect(control.getAttribute("aria-expanded")).toBe("false");
    expect(control.dataset.noticeTone).toBe("error");
    expect(flat(control)).toContain(en["staff_notice.storage.disk_full"]);
    const more = control.querySelector<HTMLElement>("[data-notice-more]")!;
    const shown = more.querySelector<HTMLElement>("[aria-hidden='true']")!;
    expect(flat(shown)).toBe(en["staff_notice.more"].replace("{n}", "2"));
    expect(flat(more.querySelector(".visually-hidden"))).toBe(
      en["staff_notice.more_label"].replace("{n}", "2"),
    );
    await expect
      .element(page.elementLocator(control))
      .toHaveAccessibleName(
        `${en["staff_notice.storage.disk_full"]} · ${en["staff_notice.tell_manager"]} ${en[
          "staff_notice.more_label"
        ].replace("{n}", "2")}`,
      );
    expect(list(el)).toBeNull();
  });

  it("words one more notice in the singular, in English and Spanish", async () => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [DISK, SPACE],
    });
    const more = () => button(el)!.querySelector("[data-notice-more]")!;
    expect(flat(more().querySelector("[aria-hidden='true']"))).toBe("+1");
    expect(flat(more().querySelector(".visually-hidden"))).toBe(en["staff_notice.more_label_one"]);
    setLocale("es-ES");
    el.requestUpdate();
    await settle(el);
    expect(flat(more().querySelector(".visually-hidden"))).toBe(es["staff_notice.more_label_one"]);
  });

  it("opens the list of every other notice in order on a tap, and closes it on a second", async () => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [DISK, SPACE, UNSENT],
    });
    await userEvent.click(button(el)!);
    await settle(el);
    expect(button(el)!.getAttribute("aria-expanded")).toBe("true");
    const items = [...list(el)!.querySelectorAll("li")];
    expect(items.map((item) => (item as HTMLElement).dataset.noticeTone)).toEqual([
      "warning",
      "notice",
    ]);
    expect(items.map(flat)).toEqual([
      en["staff_notice.storage.space_low"],
      `${en["staff_notice.fiscal.records_unsent"].replace("{n}", "3")} · ${en["staff_notice.retried"]}`,
    ]);
    expect(list(el)!.getAttribute("aria-label")).toBe(en["staff_notice.list"]);
    expect(button(el)!.getAttribute("aria-controls")).toBe(list(el)!.id);
    await userEvent.click(button(el)!);
    await settle(el);
    expect(button(el)!.getAttribute("aria-expanded")).toBe("false");
    expect(list(el)).toBeNull();
  });

  it("shows the summary line's notice once when the list is open", async () => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [DISK, SPACE],
    });
    await userEvent.click(button(el)!);
    await settle(el);
    const shown = flat(strip(el));
    expect(shown.split(en["staff_notice.storage.disk_full"])).toHaveLength(2);
    expect(shown.split(en["staff_notice.storage.space_low"])).toHaveLength(2);
    expect([...list(el)!.querySelectorAll("li")].map(flat)).toEqual([
      en["staff_notice.storage.space_low"],
    ]);
  });

  it.each([
    ["en-GB", en],
    ["es-ES", es],
  ] as const)("says Hide on the toggle while the list is open, in %s", async (locale, words) => {
    setLocale(locale);
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [DISK, SPACE],
    });
    const more = () => button(el)!.querySelector<HTMLElement>("[data-notice-more]")!;
    expect(flat(more().querySelector("[aria-hidden='true']"))).toBe("+1");
    await userEvent.click(button(el)!);
    await settle(el);
    expect(flat(more().querySelector("[aria-hidden='true']"))).toBe(words["staff_notice.hide"]);
    expect(flat(more().querySelector(".visually-hidden"))).toBe(words["staff_notice.hide_label"]);
    expect(flat(more())).not.toContain("+1");
    await userEvent.click(button(el)!);
    await settle(el);
    expect(flat(more().querySelector("[aria-hidden='true']"))).toBe("+1");
  });

  it("lets the open list take keyboard focus and draws the focus ring inside its edges", async () => {
    const { el, host } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [DISK, SPACE, UNSENT],
    });
    host.style.setProperty("--wt-focus-ring", "3px solid rgb(4, 5, 6)");
    host.style.setProperty("--wt-focus-offset", "2px");
    await userEvent.click(button(el)!);
    await settle(el);
    await userEvent.keyboard("{Tab}");
    expect(root(el).activeElement).toBe(list(el));
    expect(list(el)!.matches(":focus-visible")).toBe(true);
    const ring = getComputedStyle(list(el)!);
    expect(ring.outlineStyle).toBe("solid");
    expect(ring.outlineColor).toBe("rgb(4, 5, 6)");
    expect(ring.outlineWidth).toBe("3px");
    expect(ring.outlineOffset).toBe("-2px");
  });

  it("closes the open list when only one notice is left", async () => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [DISK, SPACE, UNSENT],
    });
    await userEvent.click(button(el)!);
    await settle(el);
    expect(list(el)).not.toBeNull();
    el.notices = [DISK];
    await settle(el);
    expect(list(el)).toBeNull();
    expect(button(el)).toBeNull();
    const line = root(el).querySelector<HTMLElement>("[data-notice-tone]")!;
    expect(line.dataset.noticeTone).toBe("error");
    expect(flat(line)).toBe(
      `${en["staff_notice.storage.disk_full"]} · ${en["staff_notice.tell_manager"]}`,
    );
    el.notices = [DISK, SPACE];
    await settle(el);
    expect(button(el)!.getAttribute("aria-expanded")).toBe("false");
    expect(list(el)).toBeNull();
  });

  it.each([
    ["error", "--wt-color-danger"],
    ["warning", "--wt-color-warning"],
    ["notice", "--wt-color-notice-info-mark"],
  ] as const)(
    "paints a %s line's icon in %s without an extra left bar",
    async (severity, token) => {
      const { el, host } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [notice("storage.space_low", severity)],
      });
      const line = root(el).querySelector<HTMLElement>("[data-notice-tone]")!;
      const expected = tokenColour(host, token);
      expect(getComputedStyle(line).borderInlineStartWidth).toBe("0px");
      expect(getComputedStyle(line.querySelector("wt-icon")!).color).toBe(expected);
      expect(line.querySelector("wt-icon")!.shadowRoot!.querySelector("path")).not.toBeNull();
      expect(getComputedStyle(line).color).toBe(tokenColour(host, "--wt-color-notice-text"));
    },
  );

  it.each(["light", "dark"] as const)("paints all three strip tones in %s", async (theme) => {
    const { el, host } = await mountWidget<TillNoticeStrip>(
      "till-notice-strip",
      { notices: [DISK] },
      theme,
    );
    const error = tokenColour(host, "--wt-color-notice-danger-tint");
    const main = tokenColour(host, "--wt-color-notice-text");
    const line = root(el).querySelector<HTMLElement>(".line")!;
    expect(getComputedStyle(line).backgroundColor).toBe(error);
    expect(getComputedStyle(line.querySelector(".main")!).color).toBe(
      tokenColour(host, "--wt-color-danger"),
    );

    el.notices = [DISK, SPACE, UNSENT];
    await settle(el);
    expect(getComputedStyle(button(el)!).backgroundColor).toBe(error);
    await userEvent.click(button(el)!);
    await settle(el);
    const [warning, info] = Array.from(list(el)!.querySelectorAll(".line"));
    expect(getComputedStyle(warning!).backgroundColor).toBe(
      tokenColour(host, "--wt-color-notice-warning-tint"),
    );
    expect(getComputedStyle(info!).backgroundColor).toBe(
      tokenColour(host, "--wt-color-notice-info-tint"),
    );
    expect(getComputedStyle(warning!.querySelector(".main")!).color).toBe(main);
    expect(getComputedStyle(info!.querySelector(".main")!).color).toBe(main);
  });

  it("keeps the whole blue notice legible with a custom venue theme", async () => {
    const { el, host } = await mountWidget<TillNoticeStrip>(
      "till-notice-strip",
      {
        notices: [UNSENT],
      },
      "dark",
    );
    host.style.setProperty("--wt-color-primary", "#178217");
    host.style.setProperty("--wt-color-text", "#273546");
    host.style.setProperty("--wt-color-text-muted", "#273546");
    const line = root(el).querySelector<HTMLElement>(".line")!;
    expect(getComputedStyle(line.querySelector("wt-icon")!).color).toBe(
      tokenColour(host, "--wt-color-notice-info-mark"),
    );
    expect(getComputedStyle(line.querySelector(".main")!).color).toBe(
      tokenColour(host, "--wt-color-notice-text"),
    );
    expect(getComputedStyle(line.querySelector(".hint")!).color).toBe(
      tokenColour(host, "--wt-color-notice-hint"),
    );
  });

  it("draws a severity it does not know in the notice tone", async () => {
    const { el, host } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: [{ ...DISK, severity: "critical" as StaffNotice["severity"] }],
    });
    const line = root(el).querySelector<HTMLElement>("[data-notice-tone]")!;
    expect(line.dataset.noticeTone).toBe("notice");
    expect(getComputedStyle(line.querySelector("wt-icon")!).color).toBe(
      tokenColour(host, "--wt-color-notice-info-mark"),
    );
  });

  it.each([
    ["one notice", [SPACE], [DISK]],
    ["three notices", [SPACE, UNSENT, CLOCK], [DISK, SPACE, UNSENT]],
  ])("announces a new most serious notice with %s", async (_form, before, after) => {
    const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
      notices: before,
    });
    expect(flat(announce(el))).toBe(en["staff_notice.storage.space_low"]);
    el.notices = after;
    await settle(el);
    expect(flat(announce(el))).toBe(en["staff_notice.storage.disk_full"]);
  });

  it("wraps a Spanish red notice inside the strip on a phone", async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    setLocale("es-ES");
    try {
      await page.viewport(1280, 844);
      const { el, host } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [CLOCK],
      });
      const line = root(el).querySelector<HTMLElement>("[data-notice-tone]")!;
      expect(flat(line)).toBe(es["staff_notice.clock.unusable"]);
      const wide = line.getBoundingClientRect().height;
      await page.viewport(390, 844);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(line.getBoundingClientRect().height).toBeGreaterThan(wide);
      expect(el.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
      expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(
        host.getBoundingClientRect().right,
      );
    } finally {
      await page.viewport(width, height);
    }
  });

  describe("while the box offers Check the time", () => {
    const checkButton = (inside: ParentNode) =>
      inside.querySelector<HTMLElement>("wt-button[data-check-time]");

    it.each([["clock.unusable", CLOCK]])(
      "draws %s's hint as a Check the time button, its words unchanged",
      async (code, shown) => {
        const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
          notices: [shown],
          checkTimeOffered: true,
        });
        const line = root(el).querySelector<HTMLElement>("[data-notice-tone]")!;
        expect(flat(line.querySelector(".main"))).toBe(
          en[`staff_notice.${code}` as keyof typeof en],
        );
        expect(flat(checkButton(line))).toBe(en["staff_notice.check_time"]);
        expect(line.querySelector(".hint")).toBeNull();
      },
    );

    describe("on a phone", () => {
      let phoneFont: FontFace;
      beforeAll(async () => {
        phoneFont = await loadPhoneFont();
      });
      afterAll(() => {
        document.fonts.delete(phoneFont);
      });
      afterEach(resetPage);

      it.each([
        ["one notice", [WAITING]],
        ["two notices", [WAITING, DISK]],
      ])(
        "puts Check the time after the whole sentence at 390 px wide, with %s",
        async (_form, notices) => {
          await pageAt(390, 844);
          const { el, host } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
            notices,
            checkTimeOffered: true,
          });
          host.style.setProperty("--wt-font-family", PHONE_FONT);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const line = root(el).querySelector<HTMLElement>("[data-notice-tone]")!;
          const main = line.querySelector<HTMLElement>(".main")!;
          expect(getComputedStyle(main).fontFamily).toBe(PHONE_FONT);
          const action = checkButton(line)!;
          const rects = main.getClientRects();
          const last = rects[rects.length - 1]!;
          const box = action.getBoundingClientRect();
          expect(rects.length).toBeGreaterThan(1);
          expect(box.top >= last.bottom - 1 || box.left >= last.right).toBe(true);
          expect(box.top).toBeGreaterThanOrEqual(main.getBoundingClientRect().bottom - 1);
          const tapMin = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
          const control = action.shadowRoot!.querySelector("button")!.getBoundingClientRect();
          expect(control.height).toBeGreaterThanOrEqual(tapMin);
          expect(control.width).toBeGreaterThanOrEqual(tapMin);
          expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(
            host.getBoundingClientRect().right,
          );
        },
      );
    });

    it("sends one till-check-time out of its shadow root on a press", async () => {
      const { el, host } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [CLOCK],
        checkTimeOffered: true,
      });
      let heard = 0;
      host.addEventListener("till-check-time", () => heard++);
      await userEvent.click(checkButton(root(el))!);
      expect(heard).toBe(1);
    });

    it("draws the button in the opened list when the clock notice is the second of two", async () => {
      const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [DISK, CLOCK],
        checkTimeOffered: true,
      });
      expect(checkButton(root(el))).toBeNull();
      await userEvent.click(button(el)!);
      await settle(el);
      const items = [...list(el)!.querySelectorAll("li")];
      expect(items).toHaveLength(1);
      expect(flat(checkButton(items[0]!))).toBe(en["staff_notice.check_time"]);
    });

    it("keeps the button out of the toggle when the clock notice is the first of two", async () => {
      const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [CLOCK, DISK],
        checkTimeOffered: true,
      });
      const toggle = button(el)!;
      expect(checkButton(toggle)).toBeNull();
      expect(
        toggle.closest("[data-notice-strip]")!.querySelector("wt-button[data-check-time]"),
      ).not.toBeNull();
      expect(flat(toggle.querySelector("[data-notice-more] [aria-hidden='true']"))).toBe("+1");
      await userEvent.click(toggle);
      await settle(el);
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(list(el)!.querySelectorAll("li")).toHaveLength(1);
    });

    it("shows just the clock refusal when no check is offered", async () => {
      const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [CLOCK],
      });
      expect(checkButton(root(el))).toBeNull();
      expect(flat(root(el).querySelector("[data-notice-tone]"))).toBe(
        en["staff_notice.clock.unusable"],
      );
    });

    it("draws no button on a disk-full notice", async () => {
      const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [DISK],
        checkTimeOffered: true,
      });
      expect(checkButton(root(el))).toBeNull();
      expect(flat(root(el).querySelector("[data-notice-tone]"))).toContain(
        en["staff_notice.tell_manager"],
      );
    });
  });
  describe("words only", () => {
    const DRAWER = notice("print_job.drawer_expired", "warning");
    const offered = { wordsOnly: true, checkTimeOffered: true, canOpenDrawer: true };

    it("draws every notice with no action, and no hint on a clock line whose check is offered", async () => {
      const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [CLOCK, WAITING, DRAWER, DISK],
        ...offered,
      });
      const toggle = button(el)!;
      expect(toggle.classList.contains("line")).toBe(true);
      expect(flat(toggle.querySelector(".words"))).toBe(en["staff_notice.clock.unusable"]);
      await userEvent.click(toggle);
      await settle(el);
      expect([...list(el)!.querySelectorAll("li")].map((item) => flat(item))).toEqual([
        en["staff_notice.clock.unconfirmed"].replace("{agreed}", "0"),
        en["staff_notice.print_job.drawer_expired"],
        `${en["staff_notice.storage.disk_full"]} · ${en["staff_notice.tell_manager"]}`,
      ]);
      expect(root(el).querySelector("wt-button")).toBeNull();
      expect(root(el).querySelector("[data-check-time]")).toBeNull();
      expect(root(el).querySelector("[data-open-drawer]")).toBeNull();
      expect(root(el).querySelectorAll(".hint")).toHaveLength(1);
    });

    it("shows just the clock refusal in words-only mode without an offer", async () => {
      const { el } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices: [CLOCK],
        wordsOnly: true,
        canOpenDrawer: true,
      });
      expect(flat(root(el).querySelector("[data-notice-tone]"))).toBe(
        en["staff_notice.clock.unusable"],
      );
    });

    it.each([
      ["one notice", [CLOCK]],
      ["one drawer notice", [DRAWER]],
      ["several notices", [DRAWER, CLOCK, DISK]],
    ])("sends no action event however it is pressed, with %s", async (_form, notices) => {
      const { el, host } = await mountWidget<TillNoticeStrip>("till-notice-strip", {
        notices,
        ...offered,
      });
      let heard = 0;
      host.addEventListener("till-check-time", () => heard++);
      host.addEventListener("till-open-drawer", () => heard++);
      const toggle = button(el);
      if (toggle !== null) {
        await userEvent.click(toggle);
        await settle(el);
      }
      for (const pressable of root(el).querySelectorAll<HTMLElement>(".line, .line *")) {
        pressable.click();
      }
      await settle(el);
      expect(heard).toBe(0);
    });
  });
});
