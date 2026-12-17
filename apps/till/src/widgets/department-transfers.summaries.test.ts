import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { TillApi } from "../api/client.js";
import { TillDepartmentTransfers } from "./department-transfers.js";
import { en, es } from "../i18n/strings.js";

const incoming = {
  id: "incoming-1",
  tabId: "tab-1",
  sourceDepartmentId: "deli",
  destinationDepartmentId: "restaurant",
  senderId: "ana",
  resolvedBy: null,
  destinationZoneId: null,
  status: "pending" as const,
  reason: null,
  createdAt: "2026-10-07T09:00:00.000Z",
  resolvedAt: null,
  revision: 0,
  summary: {
    orderNumber: 12,
    tabLabel: "Ana's lunch / Almuerzo de Ana",
    sourceDepartmentName: "Deli counter / Mostrador",
    destinationDepartmentName: "Restaurant desk / Restaurante",
  },
};
const sent = {
  ...incoming,
  id: "sent-1",
  status: "declined" as const,
  reason: "Closing soon / Cerramos pronto",
  summary: { ...incoming.summary, orderNumber: 34, tabLabel: "Pablo's dinner / Cena de Pablo" },
};
const detail = {
  request: incoming,
  tab: {
    id: "tab-1",
    revision: 9,
    status: "placed",
    label: incoming.summary.tabLabel,
    orderNumber: 12,
    deliveryTableId: null,
  },
  lines: [
    {
      id: "line-1",
      name: "Soup / Sopa",
      variantName: "Half",
      quantity: "0.500",
      unitName: { en: "l" },
      unitPriceGross: "2.80",
      note: "No salt / Sin sal",
      parentLineId: null,
    },
  ],
  outstandingWork: [
    {
      id: "work-1",
      lineId: "line-1",
      stationId: "kitchen-uuid",
      stationName: "Deli grill / Plancha",
      state: "preparing",
      note: "Collect at deli / Recoger en mostrador",
      requestedAt: null,
      firedAt: null,
      courseId: null,
    },
  ],
};
afterEach(cleanupWidgets);
for (const locale of ["en-GB", "es-ES"]) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      it(`identifies incoming and resolved tabs and their recorded station in ${locale}/${theme}/${width}`, async () => {
        const previous = currentLocale();
        await page.viewport(width, 900);
        try {
          setLocale(locale);
          const api = new TillApi(
            "",
            async () =>
              new Response(JSON.stringify(detail), {
                headers: { "content-type": "application/json" },
              }),
          );
          const { el, host } = await mountWidget<TillDepartmentTransfers>(
            "till-department-transfers",
            {
              api,
              snapshot: {
                incoming: [incoming],
                sent: [sent],
                receivingAllowed: true,
                notifications: [incoming, sent],
                error: undefined,
              },
            },
            theme,
          );
          const check = (selector: string, number: number, label: string) => {
            const text = el.shadowRoot!.querySelector(selector)?.textContent;
            expect(text).toContain(`${locale === "es-ES" ? "Cuenta" : "Tab"} ${number}`);
            expect(text).toContain(label);
            expect(text).toContain("Deli counter / Mostrador");
            expect(text).toContain("Restaurant desk / Restaurante");
          };
          check("[data-notification=incoming-1]", 12, incoming.summary.tabLabel);
          check("[data-notification=sent-1]", 34, sent.summary.tabLabel);
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/w101-transfer-summaries/${locale}-${theme}-${width}-notices.png`,
          });
          el.open = true;
          await el.updateComplete;
          check("[data-incoming=incoming-1]", 12, incoming.summary.tabLabel);
          check("[data-sent=sent-1]", 34, sent.summary.tabLabel);
          expect(el.shadowRoot!.querySelector("[data-sent=sent-1]")?.textContent).toContain(
            sent.reason,
          );
          el.shadowRoot!.querySelector<HTMLElement>("[data-view]")!.click();
          await vi.waitFor(() =>
            expect(el.shadowRoot!.querySelector("[data-current-work]")?.textContent).toContain(
              "Deli grill / Plancha",
            ),
          );
          expect(el.shadowRoot!.querySelector("[data-current-lines]")?.textContent).toContain(
            `Soup / Sopa (Half)\u00a0${locale === "es-ES" ? "0,5" : "0.5"}\u00a0l`,
          );
          expect(el.shadowRoot!.querySelector("[data-current-work]")?.textContent).toContain(
            "Soup / Sopa (Half)",
          );
          expect(el.shadowRoot!.querySelector("[data-current-work]")?.textContent).toContain(
            "Collect at deli / Recoger en mostrador",
          );
          expect(el.shadowRoot!.querySelector("[data-current-work]")?.textContent).not.toContain(
            "kitchen-uuid",
          );
          await expectNoA11yViolations(host);
          expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
          await page.screenshot({
            path: `../../__screenshots__/w101-transfer-summaries/${locale}-${theme}-${width}-detail.png`,
          });
        } finally {
          setLocale(previous);
          await page.viewport(1280, 768);
        }
      });
    }
  }
}

for (const locale of ["en-GB", "es-ES"]) {
  it(`shows the item counts on a row that carries them, and none on one that does not, in ${locale}`, async () => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      const words = locale === "es-ES" ? es : en;
      const counted = {
        ...incoming,
        counts: { ordered: 5, unsent: 1, held: 0, waiting: 2, ready: 1 },
      };
      const api = new TillApi("", async () => new Response("{}"));
      const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
        api,
        snapshot: {
          incoming: [counted],
          sent: [sent],
          receivingAllowed: true,
          notifications: [counted, sent],
          error: undefined,
        },
      });
      const chips = (selector: string) =>
        [...el.shadowRoot!.querySelectorAll<HTMLElement>(`${selector} [data-count]`)].map(
          (chip) => [chip.dataset.count, chip.textContent],
        );
      const expected = [
        ["ordered", words["order_counts.items"].replace("{n}", "5")],
        ["unsent", words["order_counts.unsent_one"]],
        ["waiting", words["order_counts.waiting"].replace("{n}", "2")],
        ["ready", words["order_counts.ready_one"]],
      ];
      expect(chips("[data-notification=incoming-1]")).toEqual(expected);
      expect(el.shadowRoot!.querySelector("[data-notification=sent-1] .counts")).toBeNull();
      el.open = true;
      await el.updateComplete;
      expect(chips("[data-incoming=incoming-1]")).toEqual(expected);
      expect(el.shadowRoot!.querySelector("[data-sent=sent-1] .counts")).toBeNull();
    } finally {
      setLocale(previous);
    }
  });
}

it.each([
  ["en-GB", "Today 21:00"],
  ["es-ES", "Hoy 21:00"],
])("shows a transfer from today on the 24-hour clock in %s", async (locale, label) => {
  const previous = currentLocale();
  const todayAtNine = new Date(2026, 11, 2, 21);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 2, 22));
  try {
    setLocale(locale);
    const api = new TillApi("", async () => new Response("{}"));
    const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
      api,
      snapshot: {
        incoming: [{ ...incoming, createdAt: todayAtNine.toISOString() }],
        sent: [],
        receivingAllowed: true,
        notifications: [],
        error: undefined,
      },
    });
    el.open = true;
    await el.updateComplete;
    const shown = el.shadowRoot!.querySelector("[data-incoming=incoming-1] time")!.textContent!;
    expect(shown).toBe(label);
  } finally {
    setLocale(previous);
    vi.useRealTimers();
  }
});

for (const locale of ["en-GB", "es-ES"]) {
  it(`says a dish waiting for the pass is waiting for it, a held dish Held, and a released dish its state, in ${locale}`, async () => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      const words = locale === "es-ES" ? es : en;
      const work = detail.outstandingWork[0]!;
      const withWaiting = {
        ...detail,
        outstandingWork: [
          {
            ...work,
            id: "work-asked",
            state: "queued",
            requestedAt: "2026-10-07T09:05:00.000Z",
            firedAt: null,
          },
          { ...work, id: "work-held", state: "queued", requestedAt: null, firedAt: null },
          {
            ...work,
            id: "work-fired",
            state: "preparing",
            requestedAt: "2026-10-07T09:05:00.000Z",
            firedAt: "2026-10-07T09:06:00.000Z",
          },
        ],
      };
      const api = new TillApi(
        "",
        async () =>
          new Response(JSON.stringify(withWaiting), {
            headers: { "content-type": "application/json" },
          }),
      );
      const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
        api,
        snapshot: {
          incoming: [incoming],
          sent: [],
          receivingAllowed: true,
          notifications: [incoming],
          error: undefined,
        },
      });
      el.open = true;
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-view]")!.click();
      const rows = () =>
        [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-current-work] li")].map((row) =>
          row.textContent!.replace(/\s+/g, " "),
        );
      await vi.waitFor(() => expect(rows()).toHaveLength(3));
      expect(rows()[0]).toContain(words["pass.waiting_for_pass"]);
      expect(rows()[1]).toContain(words["pass.column.held"]);
      expect(rows()[1]).not.toContain(words["station.state.queued"]);
      expect(rows()[1]).not.toContain(words["pass.waiting_for_pass"]);
      expect(rows()[2]).toContain(words["station.state.preparing"]);
      expect(rows()[2]).not.toContain(words["pass.waiting_for_pass"]);
    } finally {
      setLocale(previous);
    }
  });
}
