import { NavigationGuard } from "@waitron/ui/src/navigation-guard.js";
import { html } from "lit";
import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { filingSummaryAlert } from "@waitron/dashboard-modules/src/testing/fiscal-filing.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { AlertView } from "../api/servers-api.js";
import "./alert-row.js";
import type { AlertRow } from "./alert-row.js";

afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
  setLocale("es-ES");
});

const event: AlertView = {
  key: "incident:9",
  kind: "event",
  code: "payment.refund_unresolved",
  params: { amount: "12.50", paymentRef: "pi_9" },
  severity: "error",
  since: "2026-09-14T12:00:00.000Z",
  area: "payments",
};
const ongoing: AlertView = {
  key: "backup.disabled:local",
  kind: "ongoing",
  code: "backup.disabled",
  params: {},
  severity: "warning",
  since: null,
  area: "backup",
  screen: "backup",
};

async function mountRow(props: Partial<AlertRow>, setUp?: (host: HTMLElement) => void) {
  setLocale("en-GB");
  const mounted = await mountWidget<AlertRow>("dashboard-alert-row", props);
  setUp?.(mounted.host);
  return mounted;
}
const q = (el: AlertRow, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const qa = (el: AlertRow, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const lines = (el: AlertRow) =>
  qa(el, ".meta").map((line) => line.textContent!.replaceAll(" ", " ").trim());

describe("dashboard-alert-row", () => {
  it.each([
    ["error", "--wt-color-danger", "rgb(1, 2, 3)"],
    ["warning", "--wt-color-warning", "rgb(4, 5, 6)"],
    ["notice", "--wt-color-primary", "rgb(7, 8, 9)"],
  ] as const)("draws a %s with its own coloured edge", async (severity, token, colour) => {
    const { el, host } = await mountRow({ alert: { ...event, severity } });
    host.style.setProperty(token, colour);
    const item = q(el, "[data-test=alert-item]")!;
    expect(item.dataset["severity"]).toBe(severity);
    const style = getComputedStyle(item);
    expect(style.borderInlineStartColor).toBe(colour);
    expect(parseFloat(style.borderInlineStartWidth)).toBeGreaterThan(0);
  });

  it("shows the words, then one grey line of how serious, area and time", async () => {
    vi.setSystemTime(new Date("2026-09-14T15:00:00Z"));
    const { el } = await mountRow({ alert: event });
    expect(q(el, "[data-test=alert-item]")!.firstElementChild!.textContent).toContain(
      "A card refund of €12.50 has been waiting",
    );
    expect(lines(el)).toEqual(["Problem · Card payments · Today 12:00"]);
    expect(getComputedStyle(q(el, "[data-test=alert-item]")!).fontWeight).toBe("400");
  });

  it("shows an alert's code on its own line when it has no wording", async () => {
    const { el } = await mountRow({ alert: { ...ongoing, code: "example.alert" } });
    expect(lines(el)).toEqual(["example.alert", "Warning · Backups"]);
  });

  it("adds the line saying who handled it", async () => {
    vi.setSystemTime(new Date("2026-09-14T15:00:00Z"));
    const { el } = await mountRow({ alert: event, handled: html`Handled: Today 13:00 by Marta` });
    expect(lines(el)).toEqual([
      "Problem · Card payments · Today 12:00",
      "Handled: Today 13:00 by Marta",
    ]);
  });

  it("says where an alert came from after its area, unless that is the area's own name", async () => {
    vi.setSystemTime(new Date("2026-09-14T15:00:00Z"));
    const fromBar = { ...event, source: "device", deviceId: "d1", deviceName: "Bar 1" } as const;
    const bar = await mountRow({ alert: fromBar });
    expect(lines(bar.el)).toEqual(["Problem · Card payments · Bar 1 · Today 12:00"]);
    cleanupWidgets();
    const fromFiling: AlertView = { ...event, area: "fiscal", source: "fiscal_filing" };
    const english = await mountRow({ alert: fromFiling });
    expect(lines(english.el)).toEqual(["Problem · Tax filing · Today 12:00"]);
    setLocale("es-ES");
    await english.el.updateComplete;
    expect(lines(english.el)).toEqual([`Problema · ${es["alerts.area.fiscal"]} · Hoy 12:00`]);
  });

  /** The grey line's characters a person sees, line by line: a character counts when a hit test
   * at its centre reaches the element that holds it, which a clipped character's does not. */
  function seenLines(el: AlertRow): string[] {
    const details = q(el, "[data-test=alert-details]")!;
    const lines = new Map<number, string>();
    const walker = document.createTreeWalker(details, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (let i = 0; i < node.textContent!.length; i += 1) {
        const char = node.textContent![i]!;
        if (/\s/.test(char)) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getClientRects()[0];
        if (rect === undefined) continue;
        const hit = el.shadowRoot!.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
        );
        if (hit !== node.parentElement) continue;
        const top = Math.round(rect.top);
        lines.set(top, (lines.get(top) ?? "") + char);
      }
    }
    return [...lines.entries()].sort(([a], [b]) => a - b).map(([, line]) => line);
  }

  it.each([
    ["en-GB", ["Car", "Bar", "Tod"]],
    ["es-ES", ["Pag", "Bar", "Hoy"]],
  ])(
    "never starts or ends a grey line with a dot, at any width (%s)",
    async (locale, afterDots) => {
      vi.setSystemTime(new Date("2026-09-14T15:00:00Z"));
      const fromBar = { ...event, source: "device", deviceId: "d1", deviceName: "Bar 1" } as const;
      const { el, host } = await mountRow({ alert: fromBar });
      setLocale(locale);
      await el.updateComplete;
      await document.fonts.ready;
      const words = lines(el)[0]!.replaceAll(/[\s·]/g, "");
      const lineStarts = new Set<string>();
      for (let width = 100; width <= 360; width += 2) {
        host.style.inlineSize = `${width}px`;
        const seen = seenLines(el);
        expect(seen.join("").replaceAll("·", ""), `every word in view at ${width} px`).toBe(words);
        for (const line of seen) {
          expect(line.startsWith("·"), `"${line}" at ${width} px`).toBe(false);
          expect(line.endsWith("·"), `"${line}" at ${width} px`).toBe(false);
        }
        for (const line of seen.slice(1)) lineStarts.add(line.replace(/^·/, "").slice(0, 3));
      }
      // Some width breaks the line at each of its three dots.
      expect([...lineStarts]).toEqual(expect.arrayContaining(afterDots));
    },
  );

  it.each([
    ["en-GB", "Card payments", "Problem · Card payments · Today 12:00"],
    ["es-ES", es["alerts.area.payments"], `Problema · ${es["alerts.area.payments"]} · Hoy 12:00`],
    ["ca-ES", "Pagaments amb targeta", "Problema · Pagaments amb targeta · Avui 12:00"],
  ])(
    "leaves out a device whose name is the area's own words (%s)",
    async (locale, deviceName, line) => {
      vi.setSystemTime(new Date("2026-09-14T15:00:00Z"));
      const fromDevice: AlertView = { ...event, source: "device", deviceId: "d1", deviceName };
      const { el } = await mountRow({ alert: fromDevice });
      setLocale(locale);
      await el.updateComplete;
      expect(lines(el)).toEqual([line]);
    },
  );

  it.each([
    ["en-GB", "Problem · Backups · Today 12:00", "Problem · Tax filing · Backups · Today 12:00"],
    [
      "es-ES",
      "Problema · Copias de seguridad · Hoy 12:00",
      `Problema · ${es["alerts.area.fiscal"]} · Copias de seguridad · Hoy 12:00`,
    ],
  ])(
    "leaves out a source by what it is, not by its words, and keeps it in another area (%s)",
    async (locale, sameArea, otherArea) => {
      vi.setSystemTime(new Date("2026-09-14T15:00:00Z"));
      const fromBackup: AlertView = { ...event, area: "backup", source: "backup" };
      const { el } = await mountRow({ alert: fromBackup });
      setLocale(locale);
      await el.updateComplete;
      expect(lines(el)).toEqual([sameArea]);
      el.alert = { ...fromBackup, area: "fiscal" };
      await el.updateComplete;
      expect(lines(el)).toEqual([otherArea]);
    },
  );

  it("asks to mark an event handled, keeps a menu open, and shows it working while busy", async () => {
    const { el } = await mountRow({ alert: event });
    const asked = vi.fn();
    el.addEventListener("wt-alert-handle", asked);
    const handle = q(el, "[data-test=alert-handle]")!;
    expect(handle.hasAttribute("data-keep-open")).toBe(true);
    expect(handle.textContent).toBe("Mark handled");
    await userEvent.click(handle);
    expect(asked.mock.calls.map(([e]) => (e as CustomEvent).detail)).toEqual([
      { incidentId: "9", key: "incident:9" },
    ]);
    expect((asked.mock.calls[0]![0] as CustomEvent).composed).toBe(true);
    expect(handle.hasAttribute("loading")).toBe(false);
    el.busy = true;
    await el.updateComplete;
    expect(handle.hasAttribute("loading")).toBe(true);
  });

  it("goes to the screen that fixes an alert, and to Diagnostics for a stopped bucket copy", async () => {
    const stopped: AlertView = {
      ...ongoing,
      code: "backup.stream_stopped",
      params: { reason: "litestream_unavailable" },
    };
    const { el } = await mountRow({ alert: stopped, canOpen: (screen) => screen === "backup" });
    expect(q(el, "[data-test=alert-go-to-diagnostics]")).toBeNull();
    expect(q(el, "[data-test=alert-handle]")).toBeNull();
    el.canOpen = () => true;
    await el.updateComplete;
    const goTo = vi.fn();
    el.addEventListener("wt-alert-go-to", goTo);
    await userEvent.click(q(el, "[data-test=alert-go-to]")!);
    await userEvent.click(q(el, "[data-test=alert-go-to-diagnostics]")!);
    expect(goTo.mock.calls.map(([e]) => (e as CustomEvent).detail)).toEqual([
      { screen: "backup" },
      { screen: "diagnostics" },
    ]);
    expect(q(el, "[data-test=alert-go-to]")!.textContent).toBe("Go to Backups");
  });

  it("leaves out See the bills for a person who may not open Orders", async () => {
    const closed: AlertView = {
      ...event,
      code: "bill.closed_at_day_end",
      params: { businessDay: "2026-12-25", count: 4 },
      screen: "orders",
    };
    const { el } = await mountRow({ alert: closed, canOpen: () => false });
    const words = () => qa(el, "wt-button").map((button) => button.textContent);
    expect(words()).toEqual(["Mark handled"]);
    el.canOpen = () => true;
    await el.updateComplete;
    expect(words()).toEqual(["Mark handled", "See the bills"]);
  });

  it("offers no buttons where the list says the alert is already dealt with", async () => {
    const { el } = await mountRow({
      alert: { ...event, screen: "payments" },
      canOpen: () => true,
      handled: html`Handled: Today 13:00 by Marta`,
    });
    expect(qa(el, "wt-button")).toEqual([]);
  });

  it("leaves no space under the grey line when there is no button", async () => {
    const { el } = await mountRow({ alert: ongoing });
    const item = q(el, "[data-test=alert-item]")!;
    expect(qa(el, "wt-button")).toEqual([]);
    const meta = qa(el, ".meta").at(-1)!.getBoundingClientRect();
    const { paddingBottom } = getComputedStyle(item);
    expect(item.getBoundingClientRect().bottom - parseFloat(paddingBottom)).toBeCloseTo(
      meta.bottom,
      0,
    );
  });

  it("opens the filing case from the link in its words", async () => {
    const recordId = "3f2b1c9e-4e56-4ba7-8fd5-49f772ac6b23";
    const { el } = await mountRow({
      alert: filingSummaryAlert(recordId),
      canOpen: (screen) => screen === "fiscal-filing",
    });
    const previous = { state: history.state as unknown, href: location.href };
    const guard = new NavigationGuard(window, {
      isDirty: () => false,
      request: async (proceed) => {
        await proceed();
        return "proceeded";
      },
    });
    onTestFinished(() => {
      guard.dispose();
      history.replaceState(previous.state, "", previous.href);
    });
    const link = q(el, "a")!;
    expect(link.textContent).toBe("filing case");
    await userEvent.click(link);
    await expect.poll(() => location.pathname).toBe(`/fiscal-filing/case/${recordId}`);
  });
});

it("Only held orders open from missing money and only with Orders access", async () => {
  const line = { at: event.since, method: "card", cents: 3000, refunded: false };
  const alert = {
    ...event,
    code: "bill.returned_payment_conflict",
    area: "bills",
    screen: "orders",
    params: {
      lines: [
        { ...line, orderNumber: 12, orderId: "absent", held: false },
        { ...line, orderNumber: 17, orderId: "here", held: true },
        { ...line, orderNumber: 17, orderId: "here", held: true, refunded: true },
        { ...line, orderNumber: 18, orderId: "there", held: true },
      ],
    },
  };
  const { el } = await mountRow({ alert });
  expect(qa(el, "[data-money-line]")).toHaveLength(4);
  const links = () => qa(el, "[data-test=alert-go-to]");
  expect(links()).toHaveLength(0);
  el.canOpen = (screen) => screen === "orders";
  await el.updateComplete;
  expect(links().map((link) => link.shadowRoot!.querySelector("a")?.getAttribute("href"))).toEqual([
    "/orders/order/here",
    "/orders/order/there",
  ]);
  expect(links()[0]!.textContent).toContain("17");
});

it.each([
  [1, "1 booking has no table."],
  [2, "2 bookings have no table."],
] as const)("opens the first affected booking day for %i", async (count, message) => {
  const params = { count, businessDay: "2027-01-03" };
  const alert = {
    ...event,
    code: "booking.no_table",
    area: "bookings",
    screen: "bookings",
    params,
  };
  const { el } = await mountRow({ alert, canOpen: () => true });
  expect(q(el, "[data-test=alert-item]")!.textContent).toContain(message);
  const goTo = vi.fn();
  el.addEventListener("wt-alert-go-to", goTo);
  await userEvent.click(q(el, "[data-test=alert-go-to]")!);
  expect(goTo.mock.calls[0]![0].detail).toEqual({
    screen: "bookings",
    path: "/bookings/date/2027-01-03",
  });
});
