import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { held, seated, table, zone } from "../../test/party-app-fixture.js";
import { noOrderWarning, quietWarning } from "../../test/table-warning.js";
import { pendingTransfer } from "../../test/department-transfer.js";
import type { TableSignal } from "@waitron/shared";
import { countText, currentLocale, setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  openTillMore,
  pageAt,
  PHONE_FONT,
  resetPage,
} from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";

const now = Date.parse("2026-11-28T12:00:00Z");
const ready: TableSignal = {
  kind: "ready",
  byStation: [
    {
      stationId: "bar",
      stationName: "Bar",
      count: 2,
      oldestReadyAt: new Date(now - 120_000).toISOString(),
      readyWarningAfterMinutes: 3,
      collection: {
        dishes: [{ name: "Lager", quantity: "2.000" }],
        items: [{ lineId: "lager", quantity: "2.000" }],
        stationItems: [{ lineId: "lager", quantity: "2.000" }],
      },
    },
  ],
};

it("distinguishes collecting food from clearing a table in Galician", async () => {
  const priorLocale = currentLocale();
  try {
    setLocale("gl-ES");
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone],
      tables: [
        seated({ signals: [ready] }),
        table({ id: "t5", label: "5", condition: "needs_clearing" }),
      ],
      tablesAnswered: true,
      wideFloor: true,
      now,
    });
    const root = el.shadowRoot!;
    const collectionHeading = root.querySelector(".floor-job-section")?.textContent?.trim();
    expect(collectionHeading).toBe(t("floor.job_to_collect"));
    expect(collectionHeading).not.toBe(t("floor.needs_clearing"));
    expect(root.textContent).toContain(t("floor.job_clear"));
  } finally {
    cleanupWidgets();
    setLocale(priorLocale);
  }
});

it("opens Move delivery from the delivery row only when the till takes orders", async () => {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone],
    tables: [
      table({
        state: "delivery-pending",
        pendingDeliveries: 1,
        movableDeliveries: [
          { id: "order-12", orderNumber: 12, dish: { name: "Soup", count: 1 }, paid: false },
        ],
      }),
    ],
    tablesAnswered: true,
    wideFloor: true,
    api: { moveDelivery: vi.fn() } as unknown as TillFloorScreen["api"],
  });
  const move = page.getByRole("button", { name: /Move delivery · 4\b/ });
  await expect.element(move, { timeout: 2000 }).not.toBeInTheDocument();

  el.canChangeToday = true;
  await move.click({ timeout: 2000 });

  const sheet = page.getByRole("dialog", { name: "Choose an order" });
  await expect.element(sheet, { timeout: 2000 }).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Order #12 Soup · 1 item · Unpaid" }), {
      timeout: 2000,
    })
    .toBeVisible();
});

it("shows the transfer once above the narrow map or in the jobs list", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [
      { ...zone, hasPlan: true },
      { ...zone, id: "z2", name: "Terrace" },
    ],
    tables: [
      seated({
        signals: [ready],
        today: {
          placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        },
      }),
    ],
    tablesAnswered: true,
    handheld: true,
    useFloorFooter: true,
    now,
  });
  Object.assign(el, { incomingTransfers: [pendingTransfer] });
  const root = el.shadowRoot!;
  const job = page.getByRole("button", { name: "Incoming tab transfer · 2 min", exact: true });
  await expect.element(job, { timeout: 2000 }).toBeVisible();
  const map = root.querySelector<HTMLElement>("[data-floor-map]")!;
  const row = job.element().closest("li")!;
  expect(row.getBoundingClientRect().width).toBeCloseTo(el.getBoundingClientRect().width);
  map.style.color = "var(--wt-color-warning)";
  expect(getComputedStyle(row).borderInlineStartColor).toBe(getComputedStyle(map).color);
  expect(getComputedStyle(row.querySelector(".floor-job-time")!).color).toBe(
    getComputedStyle(map).color,
  );
  expect(map.getBoundingClientRect().top - row.getBoundingClientRect().bottom).toBeCloseTo(12);
  expect(getComputedStyle(row).borderRadius).toBe("0px");
  el.allZones = true;
  await el.updateComplete;
  await expect.element(job, { timeout: 2000 }).toBeVisible();
  expect(job.all()).toHaveLength(1);
  expect(
    job.element().compareDocumentPosition(root.querySelector("[data-floor-overview]")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  el.allZones = false;
  await el.updateComplete;
  const mapped = el.tables;
  el.tables = mapped.map((table) => ({ ...table, today: null }));
  await el.updateComplete;
  expect(job.element().closest("ul")?.classList.contains("floor-job-rows")).toBe(true);
  expect(job.element().compareDocumentPosition(root.querySelector('[data-job="ready"]')!)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  await page.viewport(844, 390);
  Object.assign(el, { allZones: false, tables: mapped, wideFloor: true });
  await expect.element(job, { timeout: 2000 }).toBeVisible();
  expect(job.all()).toHaveLength(1);
  expect(job.element().closest("[data-floor-job-list]")).not.toBeNull();
});

it("wraps a long department name with the age after it", async () => {
  await pageAt(390, 844);
  try {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone],
      tablesAnswered: true,
      handheld: true,
      useFloorFooter: true,
      now,
    });
    el.incomingTransfers = [
      {
        ...pendingTransfer,
        summary: {
          orderNumber: 12,
          tabLabel: null,
          sourceDepartmentName: "Terrace by the garden and the private dining room",
          destinationDepartmentName: "Restaurant",
        },
      },
    ];
    await el.updateComplete;
    const title = el.shadowRoot!.querySelector("[data-transfer-job] .floor-job-words")!;
    const age = title.querySelector(".floor-job-time")!;
    expect(age.textContent).toBe("2 min");
    expect(title.textContent).toContain("Move request from Terrace");
    const heading = document.createTreeWalker(title, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.selectNodeContents(heading);
    const lines = range.getClientRects();
    expect(lines.length).toBeGreaterThan(1);
    const lastLine = lines[lines.length - 1]!;
    const ageBounds = age.getBoundingClientRect();
    expect(ageBounds.bottom).toBeGreaterThanOrEqual(lastLine.bottom - 5);
    expect(ageBounds.right).toBeLessThanOrEqual(390);
  } finally {
    cleanupWidgets();
    await resetPage();
  }
});

it.each([
  [390, 844, "es-ES"],
  [1024, 768, "es-ES"],
  [1024, 768, "en-GB"],
] as const)(
  "keeps a due booking on one line, its Move the booking below it, at %ix%i in %s",
  async (width, height, locale) => {
    const priorLocale = currentLocale();
    const phoneFont = await loadPhoneFont();
    try {
      await pageAt(width, height);
      setLocale(locale);
      const { el, host } = await mountWidget<TillFloorScreen>("till-floor-screen", {
        zones: [{ ...zone, name: "Dining room", hasPlan: true }],
        tables: [
          seated({ nextReservation: { time: "21:30", due: true } }),
          seated({ id: "t5", label: "5", signals: [noOrderWarning()] }),
        ],
        tablesAnswered: true,
        handheld: width === 390,
        allZones: false,
        wideFloor: width === 1024,
        useFloorFooter: true,
        canChangeToday: true,
        canAnswerWarnings: true,
        now,
      });
      host.id = "app";
      host.style.setProperty("--wt-font-family", PHONE_FONT);
      const action = page.getByRole("button", { name: new RegExp(t("floor.move_booking")) });
      await expect.element(action, { timeout: 2000 }).toBeVisible();
      const root = el.shadowRoot!;
      const row = root.querySelector('[data-job-table="t4"]')!;
      const neighbor = root.querySelector('[data-job-table="t5"]')!;
      expect
        .soft(row.querySelector(".floor-job-words")!.getBoundingClientRect().left)
        .toBe(neighbor.querySelector(".floor-job-words")!.getBoundingClientRect().left);
      expect
        .soft(row.querySelector("wt-button")!.getBoundingClientRect().left)
        .toBe(neighbor.querySelector("wt-button")!.getBoundingClientRect().left);
      expect
        .soft(row.querySelector("wt-button")!.getBoundingClientRect().top)
        .toBeGreaterThanOrEqual(
          row.querySelector(".floor-job-open")!.getBoundingClientRect().bottom,
        );
      const line = row.querySelector(".floor-job-words")!;
      expect.soft(line.textContent).toBe(`${t("floor.booking_due_at")} 21:30`);
      const range = document.createRange();
      range.selectNodeContents(line);
      const tops = [...range.getClientRects()]
        .filter(({ width }) => width > 0)
        .map(({ top }) => top);
      expect.soft(Math.max(...tops) - Math.min(...tops)).toBeLessThan(5);
      expect.soft(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
      expect.soft(row.querySelector(".floor-job-name")?.textContent).toBe("4");
      const emptySeated = countText(0, "floor.job_seated_count", "floor.job_seated_one");
      expect.soft(page.getByText(emptySeated, { exact: true }).query()).toBeNull();
      el.offlineAt = Date.now();
      await el.updateComplete;
      await expect.element(action, { timeout: 2000 }).toBeDisabled();
    } finally {
      cleanupWidgets();
      document.fonts.delete(phoneFont);
      setLocale(priorLocale);
      await resetPage();
    }
  },
);

it("puts a due booking's own row below every other room job", async () => {
  try {
    await pageAt(390, 844);
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone],
      tables: [
        seated({
          timingBand: "overdue",
          waitingSince: new Date(now - 12 * 60_000).toISOString(),
          nextReservation: { time: "22:00", due: true },
        }),
        table({ id: "t6", label: "6", nextReservation: { time: "21:30" } }),
      ],
      tablesAnswered: true,
      allZones: false,
      handheld: true,
      useFloorFooter: true,
      now,
    });
    const rows = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>(".floor-job-rows > li")];
    await expect.poll(() => rows().length).toBeGreaterThan(0);
    expect(rows().map(({ dataset }) => `${dataset.job} ${dataset.jobTable ?? "counter"}`)).toEqual([
      "overdue t4",
      "reserved t6",
      "reserved t4",
    ]);
  } finally {
    cleanupWidgets();
    await resetPage();
  }
});

it("ticks a transfer's wait even when there are no table jobs", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now - 1_000);
  try {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone],
      tablesAnswered: true,
      useFloorFooter: true,
      incomingTransfers: [pendingTransfer],
    });
    const title = () =>
      el.shadowRoot!.querySelector("[data-transfer-job] .floor-job-words")!.textContent;
    expect(title()).toContain("1 min");
    await vi.advanceTimersByTimeAsync(1_000);
    await el.updateComplete;
    expect(title()).toContain("2 min");
  } finally {
    vi.useRealTimers();
  }
});

it.each([true, false])("Bar collects across rooms (All zones: %s)", async (allZones) => {
  const markServed = vi.fn().mockResolvedValue({ revision: 4 });
  const unmarkServed = vi.fn().mockResolvedValue({ revision: 5 });
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [
      { ...zone, hasPlan: true },
      { ...zone, id: "z2", name: "Terrace" },
    ],
    tables: [
      seated({ signals: [ready] }),
      seated(
        { id: "t9", label: "9", zoneId: "z2", signals: [ready] },
        { id: "v9", tableIds: ["t9"] },
      ),
      seated(
        {
          id: "t10",
          label: "10",
          zoneId: "z2",
          signals: [
            {
              kind: "ready",
              byStation: [
                {
                  stationId: "kitchen",
                  stationName: "Kitchen",
                  count: 1,
                  oldestReadyAt: new Date(now - 480_000).toISOString(),
                  readyWarningAfterMinutes: 3,
                },
              ],
            },
          ],
        },
        { id: "v10", tableIds: ["t10"] },
      ),
      seated(
        {
          id: "t8",
          zoneId: "z2",
          signals: [{ kind: "bill_requested", requestedAt: new Date(now).toISOString() }],
        },
        { id: "v8", tableIds: ["t8"] },
      ),
    ],
    useFloorFooter: true,
    allZones,
    canChangeToday: true,
    wideFloor: true,
    tablesAnswered: true,
    counterReady: [{ id: "counter", name: "Counter", count: 1, words: "1 order ready" }],
    incomingTransfers: [pendingTransfer],
    canCollectFloorJobs: true,
    api: { markServed, unmarkServed } as unknown as TillFloorScreen["api"],
    now,
  });
  const { el: shell } = await mountWidget<HTMLElementTagNameMap["till-shell"]>("till-shell", {
    activeScreen: "floor",
  });
  shell.append(el);
  const layout = page.getByRole("button", { name: /Comedor layout/ });
  if (!allZones) {
    await openTillMore(shell);
    await expect.element(layout).toBeVisible();
    await userEvent.keyboard("{Escape}");
    el.allZones = true;
    shell.floorKitchenRows = [{ stationId: "bar", label: "Bar", words: "2 cooking" }];
  }
  const bar = page.getByRole("button", { name: /Bar.*Collect/i });
  await expect.element(bar, { timeout: 1000 }).toBeVisible();
  shell.openingZones = true;
  await expect.element(bar).toBeDisabled();
  shell.openingZones = false;
  if (!allZones) await expect.element(bar).toMatchTextContent("2 cooking");
  const next = el.shadowRoot!.querySelectorAll("[data-floor-kitchen-row]")[1]!;
  const before = next.getBoundingClientRect();
  await bar.click();
  if (!allZones) {
    const heading = page.getByRole("heading", { name: "Bar", exact: true }).element();
    const title = document.createRange();
    title.selectNodeContents(heading);
    expect(title.getBoundingClientRect().left).toBeGreaterThanOrEqual(16);
    expect(el.shadowRoot!.querySelector("[data-floor-overview] wt-step-sheet")).toBeNull();
    expect(next.getBoundingClientRect()).toMatchObject({ left: before.left, top: before.top });
    const opened = vi.fn();
    shell.addEventListener("show-station", opened);
    await page.getByRole("button", { name: "Kitchen screens" }).click();
    expect(opened.mock.calls[0]![0].detail.stationId).toBe("bar");
    await bar.click();
    await page.getByRole("button", { name: "To collect" }).click();
  }
  await el.updateComplete;
  await openTillMore(shell);
  expect(layout.query()).toBeNull();
  await userEvent.keyboard("{Escape}");
  const barJobs = el.shadowRoot!.querySelector(".station-collection")!;
  expect(
    [...barJobs.querySelectorAll<HTMLElement>("[data-job-table]")].map(
      (row) => row.dataset.jobTable,
    ),
  ).toEqual(["t4", "t9"]);
  expect(barJobs.textContent).toContain("Lager\u00a0×\u00a02");
  expect(barJobs.querySelector('[data-job-table="t4"]')?.textContent).toContain("Comedor");
  expect(barJobs.querySelector('[data-job-table="t9"]')?.textContent).toContain("Terrace");
  await page.getByRole("button", { name: /Collected.*\b4\b/ }).click();
  expect(markServed).toHaveBeenCalledOnce();
  const undo = page.getByRole("button", { name: /Undo.*\b4\b/ });
  expect(undo.all()).toHaveLength(1);
  await undo.click();
  expect(unmarkServed).toHaveBeenCalledOnce();
});

it("opens the joined table from its room job", async () => {
  const joined = (id: string, label: string, x: number) =>
    table({
      id,
      label,
      zoneId: "z2",
      ...(x === 0 ? { nextReservation: { time: "21:30" } } : {}),
      today: {
        placement: { x, y: 0, width: 2, height: 2, shape: "rect", rotation: 0 },
        seats: 2,
        fixed: false,
        takenOff: false,
        joinId: "join-terrace",
        joinSeats: 4,
        zoneRevision: 0,
      },
    });
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone, { ...zone, id: "z2", name: "Terrace" }],
    selectedZoneId: "z2",
    tables: [table(), joined("t7", "7", 0), joined("t8", "8", 3)],
    tablesAnswered: true,
    useFloorFooter: true,
    wideFloor: true,
    allZones: false,
    canChangeToday: true,
    now,
  });
  const root = el.shadowRoot!;
  await userEvent.click(root.querySelector('[data-job-table="t7"] button')!);
  const seat = root.querySelector("till-seat-dialog")!;
  expect(seat.tableLabel).toBe("7 and 8");
  expect(seat.room).toBe("Terrace");
});

it.each([true, false])(
  "opens the only All zones job without choosing a room (tables answered: %s)",
  async (tablesAnswered) => {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone],
      tables: [table()],
      tablesAnswered,
      allZones: true,
      useFloorFooter: true,
      incomingTransfers: [pendingTransfer],
    });
    const opened: unknown[] = [];
    el.addEventListener("open-transfers", (event) => opened.push((event as CustomEvent).detail));
    expect(el.shadowRoot!.querySelector("[data-floor-calm]")).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Incoming tab transfer" }));
    expect(opened).toEqual([{ requestId: pendingTransfer.id, zoneId: undefined }]);
  },
);

it("keeps opening the table and collecting its dishes on separate keyboard targets", async () => {
  const markServed = vi.fn().mockResolvedValue({ revision: 4 });
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [seated({ signals: [ready] })],
    zones: [zone],
    useFloorFooter: true,
    canCollectFloorJobs: true,
    api: { markServed } as unknown as TillFloorScreen["api"],
    now,
  });
  const opened = vi.fn();
  el.addEventListener("open-table", opened);
  await expect.element(page.getByText("Lager\u00a0×\u00a02")).toBeVisible();
  const row = page.getByRole("button", { name: /\b4\b.*Lager × 2/ });
  expect(row.query()).not.toBeNull();
  (row.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toHaveBeenCalledOnce();
  await userEvent.tab();
  await userEvent.keyboard(" ");
  expect(markServed).toHaveBeenCalledOnce();
  expect(opened).toHaveBeenCalledOnce();
});

async function tableOnList() {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [seated({ signals: [ready] })],
    zones: [zone],
    useFloorFooter: true,
    now,
  });
  const opener = page.getByRole("button", { name: /\b4\b.*Lager × 2/ });
  await expect.element(opener).toBeVisible();
  return { el, opener: opener.element() as HTMLButtonElement };
}

it.each(["same row", "drag", "outside the row", "another party"] as const)(
  "releases a held List row with %s",
  async (release) => {
    const { el, opener } = await tableOnList();
    const opened = vi.fn();
    el.addEventListener("open-table", opened);
    const menu = page.getByRole("dialog", { name: /^4( |$)/ });
    const { x, y } = opener.getBoundingClientRect();
    const pointer = (target: EventTarget, type: string, dx = 0, dy = 0) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerId: 1,
          pointerType: "touch",
          clientX: x + 2 + dx,
          clientY: y + 12 + dy,
        }),
      );

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      pointer(opener, "pointerdown");
      vi.advanceTimersByTime(500);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-table-details-sheet")).toBeNull();
      if (release === "another party") {
        el.tables = [seated({ signals: [ready] }, { id: "v2" })];
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector(".floor-job-open")).toBe(opener);
      }
      if (release === "drag") pointer(window, "pointermove", 0, 20);
      pointer(
        window,
        "pointerup",
        release === "outside the row" ? -4 : 0,
        release === "drag" ? 20 : 0,
      );
      opener.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail: 1 }));
    } finally {
      vi.useRealTimers();
    }
    if (release === "same row") await expect.element(menu).toBeVisible();
    else {
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-table-details-sheet")).toBeNull();
    }
    expect(opened).not.toHaveBeenCalled();
  },
);

it("opens a List table menu with Shift+F10 and returns focus on Escape", async () => {
  const { el, opener } = await tableOnList();
  expect(getComputedStyle(opener).userSelect).toBe("none");
  opener.focus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await expect.element(page.getByRole("dialog", { name: /^4( |$)/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(opener);
});

it("keeps the List order row's outline for keyboard focus only", async () => {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [seated({ signals: [ready] })],
    zones: [zone],
    useFloorFooter: true,
    now,
  });
  const row = el.shadowRoot!.querySelector<HTMLButtonElement>(".floor-job-open")!;
  await userEvent.keyboard("{Tab}");
  row.focus();
  expect(getComputedStyle(row).outlineStyle).toBe("solid");
  await userEvent.click(row);
  expect(el.shadowRoot!.activeElement).toBe(row);
  expect(getComputedStyle(row).outlineStyle).toBe("none");
});

const unsentDraft = {
  billId: "wo-4",
  billNumber: 1,
  ownerId: "p1",
  ownerName: "Ana",
  lineCount: 2,
  savedAt: new Date(now).toISOString(),
};

it("keeps the clearing dialog on a fixed till even for a row with my draft", async () => {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [seated({ condition: "needs_clearing" }, { unsentDrafts: [unsentDraft] })],
    zones: [zone],
    useFloorFooter: true,
    handheld: false,
    hasFloorDraft: () => true,
    now,
  });
  await userEvent.click(el.shadowRoot!.querySelector(".floor-job-open")!);
  expect(el.shadowRoot!.querySelector("[data-clear-dialog]")).not.toBeNull();
});

it.each([
  {
    label: "a Not sent row",
    over: {},
    venue: { unsentDrafts: [unsentDraft] },
    job: "not-sent",
    unsentIcon: false,
    detail: { tableId: "t4", seated: true, draft: true },
  },
  {
    label: "a ready row with no unsent dishes",
    over: { signals: [ready] },
    venue: {},
    job: "ready",
    unsentIcon: false,
    detail: { tableId: "t4", seated: true },
  },
  {
    label: "a late row that also shows Not sent",
    over: {
      timingBand: "overdue" as const,
      waitingSince: new Date(now - 12 * 60_000).toISOString(),
    },
    venue: { unsentDrafts: [unsentDraft] },
    job: "overdue",
    unsentIcon: true,
    detail: { tableId: "t4", seated: true, draft: true },
  },
])(
  "opens a List order with its row's draft choice: $label",
  async ({ over, venue, job, unsentIcon, detail }) => {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [seated(over, venue)],
      zones: [zone],
      useFloorFooter: true,
      now,
    });
    const opened = vi.fn();
    el.addEventListener("open-table", opened);
    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".floor-job")];
    expect(rows.map((row) => row.dataset.job)).toEqual([job]);
    expect(rows[0]!.querySelector('.floor-job-marks wt-icon[name="floor-unsent"]') !== null).toBe(
      unsentIcon,
    );
    const row = el.shadowRoot!.querySelector(".floor-job-open")!;
    row.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }),
    );
    const action = page.getByRole("button", { name: "Open the order", exact: true });
    await expect.element(action, { timeout: 2000 }).toBeVisible();
    await action.click();
    expect(opened.mock.calls.map(([event]) => event.detail)).toEqual([detail]);
  },
);

it("ticks the minutes of a second job even when collection leads the same table", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now);
  try {
    const bill: TableSignal = {
      kind: "bill_requested",
      requestedAt: new Date(now - 109_000).toISOString(),
    };
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [seated({ signals: [ready, bill] }), table({ id: "t5", label: "5" })],
      zones: [zone],
      useFloorFooter: true,
    });
    const pay = () => page.getByRole("button", { name: /wants to pay/i }).element();
    expect((await pay()).textContent).toContain("1 min");
    expect((await pay()).querySelector(".floor-job-name")?.textContent).toBe("4");
    const root = el.shadowRoot!;
    const count = root.querySelector(".floor-job-tables")!.shadowRoot!.querySelector("button")!;
    const station = root.querySelector(".floor-job-station")!;
    const paint = (row: Element) => {
      const style = getComputedStyle(row);
      return [style.paddingInlineStart, style.fontSize, style.backgroundColor, style.borderBottom];
    };
    expect(paint(count)).toEqual(paint(station));
    expect(getComputedStyle(station.querySelector("span")!).fontSize).toBe("12px");
    await vi.advanceTimersByTimeAsync(11_000);
    await el.updateComplete;
    expect((await pay()).textContent).toContain("2 min");
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  [390, 844, "es-ES", "hace 33 min"],
  [1280, 900, "en-GB", "33 min ago"],
] as const)(
  "keeps a long job's elapsed time straight after its words, on their last line, inside the row at %i px",
  async (width, height, locale, elapsed) => {
    const priorLocale = currentLocale();
    await pageAt(width, height);
    try {
      setLocale(locale);
      const reminder = {
        groupId: "mains",
        courseName: "Mains for the birthday party at the garden table",
        dueAt: new Date(now - 33 * 60_000).toISOString(),
      };
      const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
        tables: [seated({}, { reminder })],
        zones: [zone],
        tablesAnswered: true,
        handheld: width === 390,
        wideFloor: width === 1280,
        useFloorFooter: true,
        canChangeToday: true,
        now,
      });
      const title = el.shadowRoot!.querySelector('[data-job="fire"] .floor-job-words')!;
      expect(el.shadowRoot!.querySelector(".floor-job-section")).toBeNull();
      const age = title.querySelector(".floor-job-time")!;
      expect(age.textContent).toBe(elapsed);
      expect(title.textContent!.replace(/\s+/g, " ").trim()).toMatch(new RegExp(` · ${elapsed}$`));
      const range = document.createRange();
      const heading = document.createTreeWalker(title, NodeFilter.SHOW_TEXT).nextNode()!;
      range.selectNodeContents(heading);
      expect(range.getClientRects().length).toBeGreaterThan(1);
      range.setStart(title, 0);
      range.setEndBefore(age);
      const lastLine = [...range.getClientRects()].at(-1)!;
      const ageBounds = age.getBoundingClientRect();
      expect(age.getClientRects()).toHaveLength(1);
      expect(Math.abs(ageBounds.bottom - lastLine.bottom)).toBeLessThan(5);
      expect(Math.abs(ageBounds.left - lastLine.right)).toBeLessThan(1);
      expect(ageBounds.right).toBeLessThanOrEqual(
        title.closest("button")!.getBoundingClientRect().right,
      );

      el.tables = [
        seated({}, { reminder: { ...reminder, courseName: "BirthdayDinnerSpecial".repeat(4) } }),
      ];
      await el.updateComplete;
      const longHeading = el.shadowRoot!.querySelector('[data-job="fire"] .floor-job-words')!;
      const longTitle = longHeading;
      const longAge = longTitle.querySelector(".floor-job-time")!;
      const rowEnd = longTitle.closest("button")!.getBoundingClientRect().right;
      expect(longHeading.getBoundingClientRect().right).toBeLessThanOrEqual(rowEnd);
      expect(longAge.getBoundingClientRect().right).toBeLessThanOrEqual(rowEnd);
    } finally {
      setLocale(priorLocale);
      cleanupWidgets();
      await resetPage();
    }
  },
);

it("shows the Fire job's course and time with no dish count or party totals", async () => {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [
      seated(
        {},
        {
          reminder: {
            groupId: "mains",
            courseName: "Mains",
            dueAt: new Date(now - 60_000).toISOString(),
          },
        },
      ),
    ],
    zones: [zone],
    useFloorFooter: true,
    canChangeToday: true,
    now,
  });
  const row = el.shadowRoot!.querySelector('[data-job="fire"]')!;
  expect(row.querySelector(".floor-job-name")!.textContent).toBe("4");
  expect(row.querySelector(".floor-job-words")!.textContent).toBe(
    `${t("floor.fire_named").replace("{course}", "mains")} · 1 min ago`,
  );
  expect(row.textContent).not.toMatch(/held|44\.00|€/);
});

it("keeps opening the table and opening Pay on separate keyboard targets", async () => {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [
      seated({ signals: [{ kind: "bill_requested", requestedAt: new Date(now).toISOString() }] }),
    ],
    zones: [zone],
    useFloorFooter: true,
    canPayFloorJobs: true,
    now,
  });
  const opened = vi.fn();
  el.addEventListener("open-table", opened);
  const row = page.getByRole("button", { name: /wants to pay/i });
  (row.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.tab();
  await userEvent.keyboard(" ");
  expect(opened.mock.calls.map(([event]) => event.detail)).toEqual([
    { tableId: "t4", seated: true },
    { tableId: "t4", seated: true, floorAction: { kind: "pay", partyId: "v1", billId: "wo-4" } },
  ]);
});

it("draws a late row amber, a forgotten one red and food on its way grey", async () => {
  const bands = ["forgotten", "overdue", "warm"] as const;
  const { el, host } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: bands.map((timingBand, index) =>
      seated(
        { id: timingBand, timingBand, waitingSince: new Date(now - 12 * 60_000).toISOString() },
        { id: `v${index}` },
      ),
    ),
    zones: [zone],
    useFloorFooter: true,
    now,
  });
  host.style.setProperty("--wt-color-danger", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-warning", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".floor-job")].map((row) => {
    const time = row.querySelector(".floor-job-time")!;
    return [
      row.querySelector(".floor-job-words")!.textContent,
      time.textContent,
      getComputedStyle(row).borderInlineStartColor,
      getComputedStyle(time).color,
    ];
  });
  expect(rows).toEqual([
    ["Forgotten 12 min", "Forgotten 12 min", "rgb(1, 2, 3)", "rgb(1, 2, 3)"],
    ["Late 12 min", "Late 12 min", "rgb(4, 5, 6)", "rgb(4, 5, 6)"],
    ["Food on its way · 12 min ago", "12 min ago", "rgb(7, 8, 9)", "rgb(7, 8, 9)"],
  ]);
});

it("keeps the collection colour when its minutes warn and shows clearing with a dashed strip", async () => {
  const clearing = table({
    id: "t6",
    label: "6",
    condition: "needs_clearing",
    signals: [{ kind: "needs_clearing", since: new Date(now - 180_000).toISOString() }],
  });
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [seated({ signals: [ready] }), clearing],
    zones: [zone],
    useFloorFooter: true,
    now,
  });
  const root = el.shadowRoot!;
  expect(root.querySelector(".floor-job-tables")).toBeNull();
  const collection = root.querySelector('[data-job="ready"]')!;
  const edge = () => getComputedStyle(collection).borderInlineStartColor;
  const minutes = collection.querySelector(".floor-job-time")!;
  const heading = collection.querySelector(".floor-job-heading")!;
  const headingText = document.createRange();
  headingText.selectNodeContents(heading);
  expect(
    minutes.getBoundingClientRect().left - headingText.getBoundingClientRect().right,
  ).toBeCloseTo(8);
  const fresh = edge();
  expect(getComputedStyle(minutes).color).toBe(fresh);
  expect(getComputedStyle(collection).borderInlineStartWidth).toBe("6px");
  el.now = now + 60_000;
  await el.updateComplete;
  expect(edge()).toBe(fresh);
  expect(collection.textContent).toContain("3 min");
  const clear = root.querySelector('[data-job="clearing"]')!;
  expect.soft(getComputedStyle(clear.querySelector(".floor-job-name")!).fontSize).toBe("16px");
  expect(getComputedStyle(clear).borderInlineStartStyle).toBe("dashed");
  expect(getComputedStyle(minutes).color).toBe(getComputedStyle(clear).borderInlineStartColor);
  expect(getComputedStyle(minutes).color).not.toBe(fresh);
});

it("draws the row of a table that needs moving with clearing's dashed amber edge and a held row with a solid grey one", async () => {
  const today = {
    placement: { x: 1, y: 1, width: 2, height: 2, shape: "round" as const, rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 6,
    needsMoving: true,
  };
  const { el, host } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [
      table({ id: "t7", label: "7", today }),
      table({ id: "t6", label: "6", condition: "needs_clearing" }),
      seated({ signals: [{ kind: "held", count: 1 }] }),
    ],
    zones: [{ ...zone, hasPlan: true }],
    useFloorFooter: true,
    wideFloor: true,
    now,
  });
  host.style.setProperty("--wt-color-warning", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  const edge = (job: string) => {
    const style = getComputedStyle(el.shadowRoot!.querySelector(`[data-job="${job}"]`)!);
    return [style.borderInlineStartStyle, style.borderInlineStartColor];
  };
  expect({ moving: edge("moving"), clearing: edge("clearing"), held: edge("held") }).toEqual({
    moving: ["dashed", "rgb(4, 5, 6)"],
    clearing: ["dashed", "rgb(4, 5, 6)"],
    held: ["solid", "rgb(7, 8, 9)"],
  });
});

it("leaves the guest count and bill amount off a Spanish row with Snooze at phone width", async () => {
  const priorLocale = currentLocale();
  const phoneFont = await loadPhoneFont();
  try {
    setLocale("es-ES");
    await pageAt(390, 844);
    const { el, host } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [seated({ signals: [noOrderWarning()] }, { guestCount: 2, outstanding: "32.00" })],
      zones: [zone],
      useFloorFooter: true,
      canAnswerWarnings: true,
      now,
    });
    host.id = "app";
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    const snooze = page.getByRole("button", { name: /Posponer 5 min/ });
    await expect.element(snooze).toBeVisible();
    expect(snooze.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const row = el.shadowRoot!.querySelector<HTMLElement>("[data-job=table-warning]")!;
    expect(row.textContent).not.toMatch(/32,00|comensal/);
    const detail = row.querySelector<HTMLElement>(".floor-job-words")!;
    const range = document.createRange();
    range.selectNodeContents(detail);
    const rects = [...range.getClientRects()].filter(({ width }) => width > 0);
    expect(rects.at(-1)!.top).toBeCloseTo(rects[0]!.top, 0);
  } finally {
    cleanupWidgets();
    document.fonts.delete(phoneFont);
    setLocale(priorLocale);
    await resetPage();
  }
});

it.each([
  [100, 16],
  [130, 20.5],
] as const)(
  "starts a row's words 50 px after its name, the name growing with the text size (%i, %s px)",
  async (scale, nameSize) => {
    try {
      await pageAt(390, 844, scale);
      const late = new Date(now - 12 * 60_000).toISOString();
      const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
        tables: [seated({ timingBand: "overdue", waitingSince: late })],
        zones: [zone],
        handheld: true,
        useFloorFooter: true,
        now,
      });
      const row = el.shadowRoot!.querySelector<HTMLElement>('[data-job="overdue"]')!;
      const name = row.querySelector<HTMLElement>(".floor-job-name")!;
      const words = row.querySelector<HTMLElement>(".floor-job-words")!;
      const edge = row.getBoundingClientRect().left;
      expect(name.getBoundingClientRect().left - edge).toBeCloseTo(18, 0);
      expect(words.getBoundingClientRect().left - name.getBoundingClientRect().left).toBeCloseTo(
        scale === 100 ? 50 : 2.5 * nameSize + 10,
        0,
      );
      expect(getComputedStyle(name).fontSize).toBe(`${nameSize}px`);
      expect(parseFloat(getComputedStyle(name).fontSize)).toBeGreaterThan(
        parseFloat(getComputedStyle(words).fontSize),
      );
    } finally {
      cleanupWidgets();
      await resetPage();
    }
  },
);

it("keeps every row's words at their width and height beside a long party name at 390 px", async () => {
  const phoneFont = await loadPhoneFont();
  try {
    await pageAt(390, 844);
    const since = new Date(now - 14 * 60_000).toISOString();
    const late = new Date(now - 12 * 60_000).toISOString();
    const floor = (name: string | null) => [
      seated({ timingBand: "overdue", waitingSince: late }, { tableIds: ["t4", "t5"], name }),
      seated(
        { id: "t5", label: "5", signals: [{ kind: "held", count: 1 }] },
        { tableIds: ["t4", "t5"], name },
      ),
      seated(
        { id: "t7", label: "7", signals: [quietWarning(since)] },
        { id: "v7", tableIds: ["t7"] },
      ),
    ];
    const { el, host } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: floor(null),
      zones: [zone],
      handheld: true,
      useFloorFooter: true,
      canAnswerWarnings: true,
      now,
    });
    host.id = "app";
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    await expect.element(page.getByRole("button", { name: /Snooze 5 min/ })).toBeVisible();
    const measure = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>(".floor-job-rows > .floor-job")].map(
        (row) => {
          const words = row.querySelector<HTMLElement>(".floor-job-words")!;
          const lines = document.createRange();
          lines.selectNodeContents(words);
          const tops = new Set([...lines.getClientRects()].map(({ top }) => Math.round(top)));
          return {
            name: row.querySelector(".floor-job-name")!.textContent,
            words: Math.round(words.getBoundingClientRect().width),
            lines: tops.size,
            height: Math.round(row.getBoundingClientRect().height),
          };
        },
      );
    const plain = measure();
    expect(plain.map(({ name, lines }) => [name, lines])).toEqual([
      ["4 and 5", 1],
      ["7", 1],
    ]);

    el.tables = floor("Grandma Josephine's 90th birthday");
    await el.updateComplete;
    expect(measure()).toEqual(plain);
  } finally {
    cleanupWidgets();
    document.fonts.delete(phoneFont);
    await resetPage();
  }
});

it.each([
  "Window table by the covered courtyard entrance",
  "Garden terrace by the large olive tree",
])(
  "wraps a long table name and keeps every row's words and buttons on a 390 px screen (%s)",
  async (label) => {
    const phoneFont = await loadPhoneFont();
    try {
      await pageAt(390, 844);
      const { el, host } = await mountWidget<TillFloorScreen>("till-floor-screen", {
        tables: [
          seated({
            label,
            shortName: label,
            timingBand: "overdue",
            waitingSince: new Date(now - 12 * 60_000).toISOString(),
          }),
          seated(
            {
              id: "t7",
              label: "7",
              signals: [quietWarning(new Date(now - 14 * 60_000).toISOString())],
            },
            { id: "v7", tableIds: ["t7"] },
          ),
        ],
        zones: [zone],
        handheld: true,
        useFloorFooter: true,
        canAnswerWarnings: true,
        now,
      });
      host.id = "app";
      host.style.setProperty("--wt-font-family", PHONE_FONT);
      await expect.element(page.getByRole("button", { name: /Snooze 5 min/ })).toBeVisible();
      const rows = [
        ...el.shadowRoot!.querySelectorAll<HTMLElement>(".floor-job-rows > .floor-job"),
      ];
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        const bounds = row.getBoundingClientRect();
        const words = row.querySelector<HTMLElement>(".floor-job-words")!.getBoundingClientRect();
        expect.soft(words.width).toBeGreaterThanOrEqual(150);
        expect.soft(words.right).toBeLessThanOrEqual(bounds.right);
        for (const button of row.querySelectorAll("wt-button"))
          expect.soft(button.getBoundingClientRect().right).toBeLessThanOrEqual(390);
      }
      const name = rows[0]!.querySelector<HTMLElement>(".floor-job-name")!;
      expect(name.textContent).toBe(label);
      const lines = document.createRange();
      lines.selectNodeContents(name);
      const tops = new Set([...lines.getClientRects()].map(({ top }) => Math.round(top)));
      expect.soft(tops.size).toBeGreaterThan(1);
      expect.soft(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
      expect
        .soft(name.getBoundingClientRect().right)
        .toBeLessThan(rows[0]!.querySelector(".floor-job-words")!.getBoundingClientRect().left);
    } finally {
      cleanupWidgets();
      document.fonts.delete(phoneFont);
      await resetPage();
    }
  },
);

it("keeps the job's words whole above Snooze at 320 px in Spanish", async () => {
  const priorLocale = currentLocale();
  const phoneFont = await loadPhoneFont();
  try {
    setLocale("es-ES");
    await pageAt(320, 844);
    const since = new Date(now - 133 * 60_000).toISOString();
    const { el, host } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [seated({ signals: [noOrderWarning(since)] })],
      zones: [zone],
      handheld: true,
      useFloorFooter: true,
      canAnswerWarnings: true,
      now,
    });
    host.id = "app";
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    await expect.element(page.getByRole("button", { name: /Posponer 5 min/ })).toBeVisible();
    const title = el.shadowRoot!.querySelector('[data-job="table-warning"] .floor-job-words')!;
    const age = title.querySelector(".floor-job-time")!;
    expect(age.textContent).toBe("hace 2 h 13 min");
    const heading = document.createTreeWalker(title, NodeFilter.SHOW_TEXT).nextNode()!;
    expect(heading.textContent).toBe("Tomar nota");
    const word = document.createRange();
    word.setStart(heading, 0);
    word.setEnd(heading, "Tomar".length);
    expect(word.getClientRects()).toHaveLength(1);
    expect(age.getClientRects()).toHaveLength(1);
    const before = document.createRange();
    before.setStart(title, 0);
    before.setEndBefore(age);
    const lastLine = [...before.getClientRects()].at(-1)!;
    const ageBounds = age.getBoundingClientRect();
    expect(Math.abs(ageBounds.bottom - lastLine.bottom)).toBeLessThan(5);
    expect(Math.abs(ageBounds.left - lastLine.right)).toBeLessThan(1);
    expect(ageBounds.right).toBeLessThan(title.closest("button")!.getBoundingClientRect().right);
  } finally {
    cleanupWidgets();
    document.fonts.delete(phoneFont);
    setLocale(priorLocale);
    await resetPage();
  }
});

it("names every ready dish with the same emphasis in the Floor jobs list", async () => {
  const station = (ready as Extract<TableSignal, { kind: "ready" }>).byStation[0]!;
  const dishes = [
    { name: "Lager", quantity: "2.000" },
    { name: "Bravas", quantity: "1.000" },
    { name: "Olives", quantity: "3.000" },
  ];
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [
      seated({
        signals: [
          {
            kind: "ready",
            byStation: [{ ...station, collection: { dishes, items: null, stationItems: [] } }],
          },
        ],
      }),
    ],
    zones: [zone],
    useFloorFooter: true,
    now,
  });
  const detail = () =>
    el.shadowRoot!.querySelector('[data-job="ready"] .floor-job-detail')?.textContent;
  await expect.poll(detail).toBe("Lager\u00a0×\u00a02 · Bravas · Olives\u00a0×\u00a03");
  expect(el.shadowRoot!.querySelector('[data-job="ready"] .floor-job-detail strong')).toBeNull();
});

it("offers Cleared below a bill request on an occupied table", async () => {
  const since = new Date(now - 60_000).toISOString();
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [
      seated({
        signals: [
          { kind: "bill_requested", requestedAt: since },
          { kind: "needs_clearing", since },
        ],
      }),
    ],
    zones: [zone],
    useFloorFooter: true,
    now,
  });
  const cleared = vi.fn();
  el.addEventListener("mark-cleared", cleared);
  expect(el.shadowRoot!.querySelector('[data-job="bill"]')?.textContent).toContain(
    "Clear the table",
  );
  await page.getByRole("button", { name: "Cleared · 4", exact: true }).click({ timeout: 2000 });
  expect(cleared.mock.calls[0]?.[0].detail).toEqual({ tableId: "t4" });
});

it("asks for a clearing table to be marked cleared from its row", async () => {
  const clearing = table({
    id: "t6",
    label: "6",
    condition: "needs_clearing",
    signals: [{ kind: "needs_clearing", since: new Date(now - 60_000).toISOString() }],
  });
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    tables: [clearing],
    zones: [zone],
    useFloorFooter: true,
    now,
  });
  const cleared = vi.fn();
  el.addEventListener("mark-cleared", cleared);
  await page.getByRole("button", { name: "Cleared · 6", exact: true }).click();
  expect(cleared).toHaveBeenCalledOnce();
  expect((cleared.mock.calls[0]![0] as CustomEvent).detail).toEqual({ tableId: "t6" });
});

it("sends Mark moved from the row of a table that needs moving and holds its button while it sends", async () => {
  const send = held();
  const movedTable = table({
    id: "t7",
    label: "7",
    today: {
      placement: { x: 1, y: 1, width: 2, height: 2, shape: "round", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 6,
      needsMoving: true,
    },
  });
  const mount = (canChangeToday: boolean) =>
    mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [movedTable],
      zones: [{ ...zone, hasPlan: true }],
      useFloorFooter: true,
      canChangeToday,
      api: { markMovedToday: send.call } as unknown as TillFloorScreen["api"],
      wideFloor: true,
      now,
    });
  const button = () => page.getByRole("button", { name: "Mark moved · 7", exact: true });

  const readOnly = await mount(false);
  await expect
    .poll(() => readOnly.el.shadowRoot!.querySelector('[data-job="moving"]'))
    .not.toBeNull();
  expect(button().query()).toBeNull();
  readOnly.el.remove();

  await mount(true);
  await button().click();
  expect(send.call.mock.calls).toEqual([["t7", 6]]);
  await expect.element(button()).toBeDisabled();
  send.answer.settle({ zoneId: "z1", revision: 7 });
  await expect.element(button()).not.toBeDisabled();
});

describe.each([
  [390, 844],
  [1024, 768],
] as const)("a table warning's answers at %ix%i", (width, height) => {
  async function mountWarnings() {
    await pageAt(width, height);
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      zones: [zone],
      tables: [
        seated({ id: "t4", label: "4", signals: [quietWarning()] }),
        seated({ id: "t5", label: "5", signals: [noOrderWarning()] }, { id: "p5" }),
      ],
      tablesAnswered: true,
      handheld: width === 390,
      allZones: false,
      wideFloor: width === 1024,
      useFloorFooter: true,
      canAnswerWarnings: true,
      now,
    });
    return el;
  }
  const rowOf = (el: TillFloorScreen, id: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(`[data-job-table="${id}"]`)!;

  it("draws Snooze 5 min then Checked below a quiet table's words, level with them", async () => {
    try {
      const el = await mountWarnings();
      const row = rowOf(el, "t4");
      await expect.element(page.getByRole("button", { name: /Checked · 4/ })).toBeVisible();
      const buttons = [...row.querySelectorAll("wt-button")];
      expect(buttons.map((button) => button.textContent!.trim())).toEqual([
        t("floor.snooze_warning"),
        t("floor.checked_warning"),
      ]);
      const detail = row.querySelector(".floor-job-open")!.getBoundingClientRect();
      const title = row.querySelector(".floor-job-words")!;
      const words = document.createRange();
      words.selectNodeContents(title);
      const wordsLeft = [...words.getClientRects()].find(({ width }) => width > 0)!.left;
      for (const button of buttons) {
        const bounds = button.getBoundingClientRect();
        expect.soft(bounds.top).toBeGreaterThanOrEqual(detail.bottom);
        expect.soft(bounds.height).toBeGreaterThanOrEqual(44);
      }
      expect.soft(buttons[0]!.getBoundingClientRect().left).toBeCloseTo(wordsLeft, 0);
      expect
        .soft(row.querySelector(".floor-job-open")!.getBoundingClientRect().right)
        .toBeCloseTo(row.querySelector(".floor-job-answers")!.getBoundingClientRect().right, 0);
      expect
        .soft(buttons[1]!.getBoundingClientRect().left)
        .toBeGreaterThan(buttons[0]!.getBoundingClientRect().right);
      el.offlineAt = Date.now();
      await el.updateComplete;
      await expect.element(page.getByRole("button", { name: /Snooze 5 min · 4/ })).toBeDisabled();
      await expect.element(page.getByRole("button", { name: /Checked · 4/ })).toBeDisabled();
    } finally {
      cleanupWidgets();
      await resetPage();
    }
  });

  it("sends each answer with the quiet table's warning", async () => {
    try {
      const el = await mountWarnings();
      const sent: unknown[] = [];
      el.addEventListener("table-warning-answer", (event) =>
        sent.push((event as CustomEvent).detail),
      );
      await page.getByRole("button", { name: /Snooze 5 min · 4/ }).click();
      await page.getByRole("button", { name: /Checked · 4/ }).click();
      expect(sent).toEqual([
        {
          tableId: "t4",
          partyId: expect.any(String),
          kind: "quiet_table",
          dueAt: quietWarning().dueAt,
          answer: "snooze",
        },
        {
          tableId: "t4",
          partyId: expect.any(String),
          kind: "quiet_table",
          dueAt: quietWarning().dueAt,
          answer: "checked",
        },
      ]);
    } finally {
      cleanupWidgets();
      await resetPage();
    }
  });

  it("draws Take the order's Snooze 5 min alone below its words, level with them", async () => {
    try {
      const el = await mountWarnings();
      const row = rowOf(el, "t5");
      await expect.element(page.getByRole("button", { name: /Snooze 5 min · 5/ })).toBeVisible();
      const buttons = [...row.querySelectorAll("wt-button")];
      expect(buttons).toHaveLength(1);
      const open = row.querySelector(".floor-job-open")!.getBoundingClientRect();
      const bounds = buttons[0]!.getBoundingClientRect();
      const words = row.querySelector(".floor-job-words")!.getBoundingClientRect();
      expect.soft(bounds.top).toBeGreaterThanOrEqual(open.bottom);
      expect.soft(bounds.left).toBeCloseTo(words.left, 0);
      expect.soft(bounds.height).toBeGreaterThanOrEqual(44);
    } finally {
      cleanupWidgets();
      await resetPage();
    }
  });

  it.each(["en-GB", "es-ES"])(
    "draws Snooze 5 min at one width on Take the order's row and Check the table's (%s)",
    async (locale) => {
      const priorLocale = currentLocale();
      try {
        setLocale(locale);
        const el = await mountWarnings();
        const snooze = (id: string) => rowOf(el, id).querySelector("wt-button")!;
        await expect.element(page.getByRole("button", { name: /· 5$/ })).toBeVisible();
        const alone = snooze("t5").getBoundingClientRect().width;
        expect(alone).toBeGreaterThan(44);
        expect(snooze("t4").getBoundingClientRect().width).toBeCloseTo(alone, 1);
      } finally {
        cleanupWidgets();
        setLocale(priorLocale);
        await resetPage();
      }
    },
  );
});

describe("one row per table", () => {
  const minutesAgo = (m: number) => new Date(now - m * 60_000).toISOString();
  const draft = {
    billId: "wo-4",
    billNumber: 1,
    ownerId: "p1",
    ownerName: "Marta Ruiz",
    lineCount: 2,
    savedAt: minutesAgo(3),
  };

  async function mountRows(tables: Parameters<typeof seated>[0][], props = {}) {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: tables.map((over) => seated(over)),
      zones: [zone],
      useFloorFooter: true,
      now,
      ...props,
    });
    return [...el.shadowRoot!.querySelectorAll<HTMLElement>(".floor-job")];
  }

  it("shows the table's name, its job with the course, and its other jobs as bare grey icons", async () => {
    const { el, host } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [
        seated(
          {
            timingBand: "overdue",
            waitingSince: minutesAgo(12),
            waitingCourseName: "Mains",
            signals: [{ kind: "held", count: 1 }],
          },
          { unsentDrafts: [draft], guestCount: 4 },
        ),
        seated(
          { id: "t5", label: "5", timingBand: "warm", waitingSince: minutesAgo(9) },
          { id: "v5", tableIds: ["t5"], guestCount: 2 },
        ),
      ],
      zones: [zone],
      useFloorFooter: true,
      now,
    });
    host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".floor-job")];
    expect(
      rows.map((row) => [
        row.dataset.job,
        row.querySelector(".floor-job-name")!.textContent!.trim(),
        row.querySelector(".floor-job-words")!.textContent!.replace(/\s+/g, " ").trim(),
        [...row.querySelectorAll(".floor-job-marks wt-icon")].map((icon) => [
          icon.getAttribute("name"),
          getComputedStyle(icon).color,
        ]),
      ]),
    ).toEqual([
      [
        "overdue",
        "4",
        "Mains · Late 12 min",
        [
          ["floor-unsent", "rgb(7, 8, 9)"],
          ["floor-held", "rgb(7, 8, 9)"],
        ],
      ],
      ["waiting", "5", "Food on its way · 9 min ago", []],
    ]);
    for (const row of rows) {
      expect(row.textContent).not.toMatch(/guest|€|Marta|Dining/i);
      expect(getComputedStyle(row.querySelector(".floor-job-name")!).fontSize).toBe("16px");
      expect(getComputedStyle(row.querySelector(".floor-job-words")!).fontSize).toBe("14px");
    }
    expect(rows[0]!.getBoundingClientRect().height).toBe(rows[1]!.getBoundingClientRect().height);
  });

  it("names the row's icons to a screen reader, in the Key's words where the Key has a line", async () => {
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [
        seated(
          {
            timingBand: "overdue",
            waitingSince: minutesAgo(12),
            waitingCourseName: "Mains",
            condition: "needs_clearing",
            signals: [{ kind: "held", count: 1 }],
          },
          { unsentDrafts: [draft] },
        ),
      ],
      zones: [zone],
      useFloorFooter: true,
      now,
    });
    await expect
      .element(el.shadowRoot!.querySelector<HTMLElement>(".floor-job-open"))
      .toHaveAccessibleName("4 Mains · Late 12 min , Not sent , Held");
  });

  it("says only the state and its time when the late dish has no course", async () => {
    const rows = await mountRows([{ timingBand: "forgotten", waitingSince: minutesAgo(23) }]);
    expect(rows[0]!.querySelector(".floor-job-words")!.textContent!.trim()).toBe(
      "Forgotten 23 min",
    );
  });

  it("keeps both Pay and Cleared on the same row", async () => {
    const rows = await mountRows(
      [
        {
          condition: "needs_clearing",
          signals: [{ kind: "bill_requested", requestedAt: minutesAgo(2) }],
        },
      ],
      { canPayFloorJobs: true },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dataset.job).toBe("bill");
    expect(
      [...rows[0]!.querySelectorAll("wt-button")].map((button) => button.textContent!.trim()),
    ).toEqual([t("action.pay"), t("floor.job_cleared")]);
    expect(
      [...rows[0]!.querySelectorAll(".floor-job-marks wt-icon")].map((icon) =>
        icon.getAttribute("name"),
      ),
    ).toEqual([]);
  });
});

it("draws the jobs list in List when the frame gives the screen no bottom bar", async () => {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone],
    tables: [
      seated({ signals: [noOrderWarning(new Date(now).toISOString())] }),
      table({ id: "t5", label: "5" }),
    ],
    tablesAnswered: true,
    now,
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-job-table=t4]")).not.toBeNull();
  expect(
    [...root.querySelectorAll("[data-table]")].map(
      (card) => card.closest("wt-disclosure")?.getAttribute("heading") ?? "no folded group",
    ),
  ).toEqual([countText(1, "floor.job_free_count", "floor.job_free_one")]);
});

it("brings back Not sent on a quiet floor without another read", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now + 59_000);
  try {
    const row = { ...seated({}, { unsentDrafts: [unsentDraft] }), floorPerson: "p-sam" };
    const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
      tables: [row],
      zones: [zone],
      useFloorFooter: true,
      tablesAnswered: true,
    });
    const job = () => el.shadowRoot!.querySelector('[data-job="not-sent"]');
    expect(job()).toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    await el.updateComplete;
    expect(job()).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
