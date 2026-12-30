import { slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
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
          await el.shadowRoot!.querySelector("wt-step-sheet")!.updateComplete;
          const { sheet } = slideOf(el);
          await slidIn(sheet);
          const first = el.shadowRoot!.querySelector("wt-step-sheet > h3")!;
          expect(parseFloat(getComputedStyle(first).marginTop)).toBeLessThan(12);
          for (const heading of el.shadowRoot!.querySelectorAll("wt-step-sheet > h3")) {
            expect(parseFloat(getComputedStyle(heading).letterSpacing)).toBeGreaterThan(0);
          }
          const bounds = sheet.getBoundingClientRect();
          if (width === 390) expect(bounds.bottom).toBeCloseTo(window.innerHeight, 0);
          else expect(bounds.top + bounds.bottom).toBeCloseTo(window.innerHeight, 0);
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/w101-transfer-summaries/${locale}-${theme}-${width}-list.png`,
          });
          const row = el.shadowRoot!.querySelector("wt-answer-row")!;
          const title = el.shadowRoot!.querySelector("h2")!;
          const close = el
            .shadowRoot!.querySelector("wt-step-sheet")!
            .shadowRoot!.querySelector("wt-icon-button")!
            .getBoundingClientRect();
          expect(title.getBoundingClientRect().top).toBeGreaterThan(close.top);
          expect(title.getBoundingClientRect().left).toBeCloseTo(
            row.shadowRoot!.querySelector("[part=label]")!.getBoundingClientRect().left,
            0,
          );
          expect(row.label).toContain(locale === "es-ES" ? "N.º\u00a012" : "No.\u00a012");
          expect(row.label).toContain(incoming.summary.tabLabel);
          expect(row.description).toContain(incoming.summary.sourceDepartmentName);
          const answer = el.shadowRoot!.querySelector("[data-sent=sent-1]")!.textContent!;
          expect(answer).toContain(locale === "es-ES" ? "N.º\u00a034" : "No.\u00a034");
          expect(answer).toContain(sent.summary.tabLabel);
          expect(answer).toContain(sent.summary.destinationDepartmentName);
          expect(el.shadowRoot!.querySelector("[data-sent=sent-1]")?.textContent).toContain(
            sent.reason,
          );
          el.shadowRoot!.querySelector<HTMLElement>("[data-view]")!.click();
          await vi.waitFor(() =>
            expect(el.shadowRoot!.querySelector("[data-current-lines] li")?.textContent).toContain(
              "Deli grill / Plancha",
            ),
          );
          expect(el.shadowRoot!.querySelector("[data-current-lines]")?.textContent).toContain(
            `Soup / Sopa (Half)\u00a0${locale === "es-ES" ? "0,5" : "0.5"}\u00a0l`,
          );
          expect(el.shadowRoot!.querySelector("[data-current-lines] li")?.textContent).toContain(
            "Soup / Sopa (Half)",
          );
          expect(el.shadowRoot!.querySelector("[data-current-lines] li")?.textContent).toContain(
            "Collect at deli / Recoger en mostrador",
          );
          expect(
            el.shadowRoot!.querySelector("[data-current-lines] li")?.textContent,
          ).not.toContain("kitchen-uuid");
          await slidIn(slideOf(el).sheet);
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
      expect(el.shadowRoot!.querySelector("wt-answer-row")?.description).toContain(expected[0]![1]);
      expect(el.shadowRoot!.querySelector("[data-sent=sent-1] .counts")).toBeNull();
    } finally {
      setLocale(previous);
    }
  });
}

it.each([
  ["en-GB", "From Deli counter / Mostrador · 2 min ago"],
  ["es-ES", "Origen: Deli counter / Mostrador · hace 2 min"],
])("shows the source and age of a pending transfer in %s", async (locale, label) => {
  const previous = currentLocale();
  const todayAtNine = new Date(2026, 11, 2, 21);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 2, 21, 2));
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
    const shown = el.shadowRoot!.querySelector("wt-answer-row")?.description;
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
          { ...work, id: "other", lineId: "no-longer-listed", stationName: null },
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
        [
          ...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-current-lines] [data-station]"),
        ].map((row) => row.textContent!.replace(/\s+/g, " "));
      await vi.waitFor(() => expect(rows()).toHaveLength(4));
      const dishes = el.shadowRoot!.querySelectorAll("[data-current-lines] li");
      expect(dishes).toHaveLength(2);
      expect(dishes[1]?.textContent).toContain(words["department_transfer.unrecorded_item"]);
      expect(rows()[3]).toContain(words["department_transfer.unrecorded_station"]);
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

it("folds both directions of history by answer time and leaves pending requests outside", async () => {
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    api: new TillApi("", async () => new Response("{}")),
    open: true,
    snapshot: {
      incoming: [incoming],
      sent: [
        { ...sent, resolvedAt: "2026-10-07T09:05:00.000Z" },
        { ...incoming, id: "waiting" },
      ],
      receivedHistory: [
        {
          ...incoming,
          id: "withdrawn",
          status: "withdrawn",
          createdAt: "2026-10-07T08:30:00.000Z",
          resolvedAt: "2026-10-07T09:10:00.000Z",
        },
        { ...incoming, id: "accepted", status: "accepted", resolvedAt: "2026-10-07T09:02:00.000Z" },
      ],
      receivingAllowed: true,
      notifications: [],
      error: undefined,
    },
  });
  const root = el.shadowRoot!;
  const headings = () =>
    [...root.querySelectorAll("wt-step-sheet > h3")].map((heading) => heading.textContent);
  expect(headings()).toEqual(["To answer", "Sent, not answered yet"]);
  const earlier = () => root.querySelector("wt-disclosure");
  expect(earlier()?.open).toBe(false);
  expect(root.querySelector("wt-answer-row[data-review]")?.getAttribute("description")).toContain(
    "To Restaurant desk / Restaurante",
  );
  expect(root.querySelector("[data-incoming] [data-view]")).not.toBeNull();
  earlier()!.shadowRoot!.querySelector("button")!.click();
  await expect.poll(() => earlier()?.open).toBe(true);
  expect([...earlier()!.querySelectorAll("time")].map((time) => time.dateTime)).toEqual([
    "2026-10-07T09:10:00.000Z",
    "2026-10-07T09:05:00.000Z",
    "2026-10-07T09:02:00.000Z",
  ]);
  expect(earlier()!.textContent).toContain("Withdrawn by Deli counter / Mostrador");
  expect(earlier()!.textContent).toContain("Restaurant desk / Restaurante accepted");
  expect(earlier()!.textContent).toContain(
    "Restaurant desk / Restaurante declined: " + sent.reason,
  );
  expect(earlier()!.querySelector("wt-button")).toBeNull();
  root.querySelector<HTMLElement>("[data-review]")!.click();
  await el.updateComplete;
  expect(root.querySelector("[data-withdraw-transfer]")).not.toBeNull();
  expect(root.querySelector("wt-step-sheet")!.closeLabel).toBe("");
  root.querySelector<HTMLElement>(".heading-back")!.click();
  await el.updateComplete;
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  expect(earlier()?.open).toBe(false);
  el.snapshot = { ...el.snapshot, sent: [], receivedHistory: [] };
  await el.updateComplete;
  expect(earlier()).toBeNull();
  expect(headings()).toEqual(["To answer"]);
  el.snapshot = { ...el.snapshot, incoming: [] };
  await el.updateComplete;
  expect(headings()).toEqual([]);
  expect(root.querySelector(".empty-read-message")?.textContent).toBe("No transfers waiting.");
});

it("shows a loading status until the first list arrives", async () => {
  const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
    open: true,
    snapshot: {
      incoming: [],
      sent: [],
      notifications: [],
      receivingAllowed: undefined,
      error: undefined,
    },
  });
  const reading = () => el.shadowRoot!.querySelector("[role=status] wt-placeholder");
  expect(reading()).not.toBeNull();
  el.snapshot = { ...el.snapshot, receivingAllowed: false };
  await el.updateComplete;
  expect(reading()).toBeNull();
  expect(el.shadowRoot!.querySelector(".empty-read-message")).not.toBeNull();
});
