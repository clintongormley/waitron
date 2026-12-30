import { slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { transferNotice } from "./department-transfer-notice.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { TillApi } from "../api/client.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "../screens/till-counter-floor.js";
import type { TillCounterFloor } from "../screens/till-counter-floor.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";
import { TillDepartmentTransfers } from "./department-transfers.js";

afterEach(cleanupWidgets);
const tableLabel = "Garden terrace — North 1 + North 2";
const base = {
  zoneId: "zone-counter",
  id: "bill",
  orderNumber: 12,
  label: "Birthday bill",
  tableLabel,
  items: [],
  total: "18.50",
  openedAt: "2026-10-19T10:00:00.000Z",
};
const held: HeldOrderSummary = {
  ...base,
  counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 0 },
  outstanding: base.total,
  hasPayments: false,
  partyId: null,
  billNumber: null,
  billName: null,
  signals: [],
};
const waiting: CounterWaitingOrder = {
  ...base,
  id: "waiting",
  status: "placed",
  settledAt: null,
  readyAt: base.openedAt,
  collectedAt: null,
  canHandOver: true,
  serviceMode: "ticket_then_pay",
  movableDishes: [],
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 1 },
};
const transfer = {
  id: "transfer",
  tabId: "bill",
  sourceDepartmentId: "counter",
  destinationDepartmentId: "dining",
  senderId: "sender",
  resolvedBy: null,
  destinationZoneId: null,
  status: "pending" as const,
  reason: null,
  createdAt: base.openedAt,
  resolvedAt: null,
  revision: 0,
  summary: {
    orderNumber: 12,
    tabLabel: base.label,
    tableLabel,
    sourceDepartmentName: "Counter",
    destinationDepartmentName: "Dining room",
  },
};

describe("A765 visible order table names", () => {
  it("identifies a bill moved to the Counter by its place without its typed name while parked", async () => {
    const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
      zoneId: "zone-counter",
      parked: [
        held,
        { ...held, id: "another-bill", tableLabel: "Former patio", zoneId: "terrace" },
      ],
    });
    const root = el.shadowRoot!.querySelector("till-held-orders")!.shadowRoot!;
    const text = root.querySelector(".summary")!.textContent;
    expect(text).toContain(tableLabel);
    expect(text).not.toContain(base.label);
    expect(
      page
        .elementLocator(el)
        .getByRole("button", { name: /Former patio/ })
        .query(),
    ).toBeNull();
    expect(root.querySelector("wt-row-actions")).toBeNull();
    expect(
      page.elementLocator(el).getByRole("button", { name: tableLabel }).query(),
    ).not.toBeNull();
  });

  it("names the delivery table in Ready and in its Pay action", async () => {
    const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
      zoneId: "zone-counter",
      waiting: [waiting],
    });
    const root = el.shadowRoot!.querySelector("till-counter-waiting")!.shadowRoot!;
    expect(root.querySelector(".summary")!.textContent).toContain(tableLabel);
    expect(root.querySelector(".summary")!.textContent).toContain(base.label);
    expect(root.querySelector("[data-waiting-pay]")!.getAttribute("aria-label")).toContain(
      tableLabel,
    );
  });

  it("names the current table in transfer notices, lists and detail without replacing the tab label", async () => {
    const detail = {
      request: transfer,
      tab: {
        id: "bill",
        revision: 0,
        status: "placed",
        label: base.label,
        orderNumber: 12,
        deliveryTableId: "table",
      },
      lines: [],
      outstandingWork: [],
    };
    const api = new TillApi(
      "",
      async () =>
        new Response(JSON.stringify(detail), { headers: { "content-type": "application/json" } }),
    );
    const { el } = await mountWidget<TillDepartmentTransfers>("till-department-transfers", {
      api,
      open: true,
      snapshot: {
        incoming: [transfer],
        sent: [],
        receivingAllowed: true,
        notifications: [transfer],
        error: undefined,
      },
    });
    expect(transferNotice(transfer)).toContain(tableLabel);
    expect(el.shadowRoot!.querySelector("wt-answer-row")!.label).toContain(tableLabel);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-view]")!);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-current-tab]")?.textContent).toContain(tableLabel),
    );
    expect(el.shadowRoot!.querySelector("[data-current-tab]")!.textContent).toContain(base.label);
  });

  it.each([null, "Alex"])("shows an absent or duplicate order label %s once", async (label) => {
    const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
      zoneId: "zone-counter",
      parked: [{ ...held, label, tableLabel: label ?? undefined }],
    });
    const row = el.shadowRoot!.querySelector("till-held-orders")!;
    expect(row.shadowRoot!.querySelector(".number")?.textContent?.trim()).toBe(
      label === null ? "No. 12" : `No. 12 · ${label}`,
    );
    expect(row.shadowRoot!.querySelector(".order-name")?.textContent?.trim() ?? null).toBe(
      label === null ? null : `· ${label}`,
    );
  });
});

describe.each(["en-GB", "es-ES"])("A765 native table names %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])("fits and names joined tables at %i", async (width) => {
      const before = { locale: currentLocale(), width: innerWidth, height: innerHeight };
      await page.viewport(width, 900);
      setLocale(locale);
      try {
        const { el, host } = await mountWidget<TillCounterFloor>(
          "till-counter-floor",
          {
            zoneId: "zone-counter",
            parked: [held],
            waiting: [
              {
                ...waiting,
                label: "Riley",
                tableLabel: undefined,
                counter: true,
                status: "settled",
                settledAt: base.openedAt,
                serviceMode: null,
              },
            ],
          },
          theme,
        );
        for (const [tag, place] of [
          ["till-held-orders", tableLabel],
          ["till-counter-waiting", `${t("station.counter")} · Riley`],
        ] as const) {
          const label = el
            .shadowRoot!.querySelector(tag)!
            .shadowRoot!.querySelector<HTMLElement>(".order-name")!;
          expect(label.textContent).toContain(place);
          expect(label.checkVisibility()).toBe(true);
          expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        }
        await expectNoA11yViolations(host);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: `__screenshots__/moved-order-place/${locale}-${theme}-${width}-counter.png`,
        });
        const detail = {
          request: transfer,
          tab: {
            id: "bill",
            revision: 0,
            status: "placed",
            label: base.label,
            orderNumber: 12,
            deliveryTableId: "table",
          },
          lines: [],
          outstandingWork: [],
        };
        const api = new TillApi(
          "",
          async () =>
            new Response(JSON.stringify(detail), {
              headers: { "content-type": "application/json" },
            }),
        );
        const moved = await mountWidget<TillDepartmentTransfers>(
          "till-department-transfers",
          {
            api,
            open: true,
            snapshot: {
              incoming: [transfer],
              sent: [{ ...transfer, id: "sent", status: "accepted" }],
              receivingAllowed: true,
              notifications: [],
              error: undefined,
            },
          },
          theme,
        );
        const checkName = (selector: string) => {
          const row = moved.el.shadowRoot!.querySelector<HTMLElement>(selector)!;
          expect(row.querySelector("wt-answer-row")?.label ?? row.textContent).toContain(
            tableLabel,
          );
          expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        };
        const earlier = moved.el.shadowRoot!.querySelector("wt-disclosure")!;
        earlier.open = true;
        await earlier.updateComplete;
        checkName("[data-incoming=transfer]");
        checkName("[data-sent=sent]");
        await userEvent.click(moved.el.shadowRoot!.querySelector<HTMLElement>("[data-view]")!);
        await vi.waitFor(() =>
          expect(moved.el.shadowRoot!.querySelector("[data-current-tab]")?.textContent).toContain(
            tableLabel,
          ),
        );
        checkName("[data-current-tab]");
        await slidIn(slideOf(moved.el).sheet);
        await expectNoA11yViolations(moved.host);
        await page.screenshot({
          path: `__screenshots__/a765-table-names/${locale}-${theme}-${width}-transfer.png`,
        });
      } finally {
        setLocale(before.locale);
        await page.viewport(before.width, before.height);
      }
    });
  });
});
