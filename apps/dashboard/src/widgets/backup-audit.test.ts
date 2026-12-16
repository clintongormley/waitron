import { page, userEvent } from "vitest/browser";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import type { LitElement } from "lit";
import type { WtInput } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { DashboardApi } from "../api/client.js";
import { catalanPaymentChecks } from "../i18n/strings/payment-checks.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "../screens/payments-screen.js";

afterEach(() => {
  cleanupWidgets();
  localStorage.removeItem("waitron.payments.paired-audit.table:columns");
  setLocale("en");
  vi.restoreAllMocks();
});
const readPanel = (el: LitElement) =>
  el.shadowRoot!.querySelector("[data-test=audit-read-error] [data-first-read-failed]");
const result = {
  day: "2026-07-01",
  timeZone: "Europe/Madrid",
  complete: false,
  pairedAudit: {
    complete: false,
    matched: 1,
    toCheck: 2,
    rows: (
      [
        "refunded_at_sumup",
        "matched",
        "refunded_before_check",
        "resolved",
        "partly_refunded_before_check",
      ] as const
    ).map((status, index) => ({
      paymentRef: `paired-${index}`,
      references: [`charge-${index}`],
      amount: status === "partly_refunded_before_check" ? "10.00" : "42.50",
      settledAt: "2026-07-01T18:46:00.000Z",
      readerName: index === 0 ? "Terrace reader" : "Counter reader",
      billNumber: index === 0 ? 41 : null,
      orderNumber: 41 + index,
      tableName: index === 0 ? "Table 6" : null,
      statuses: [status],
    })),
  },
  backupMatches: [
    {
      references: ["charge-7"],
      amount: "10.25",
      settledAt: "2026-07-01T12:00:00.000Z",
      paymentRef: "manual-7",
      workingOrderId: "order-7",
      externalMachine: "Backup Solo",
      externalRef: "operation-7",
    },
  ],
  refundAudit: {
    complete: false,
    checkedAt: ["2026-07-03T00:05:00.000Z"],
    matches: [
      {
        reason: "confirmed",
        processorRef: "charge-r",
        providerRefundRef: "refund-r",
        paymentRef: "payment-r",
        workingOrderId: "order-r",
        externalMachine: null,
        externalRef: null,
        providerAmount: "2.35",
        localAmount: "2.35",
        providerAt: "2026-07-01T13:00:00.000Z",
        localAt: "2026-07-01T13:01:00.000Z",
      },
    ],
    agreements: [],
    exceptions: [],
    outside: [],
  },
  backupUnmatched: [
    {
      kind: "recorded",
      references: [],
      amount: "42.00",
      settledAt: "2026-07-01T15:00:00.000Z",
      reason: "unmatched",
      paymentRef: "recorded-42",
      workingOrderId: "order-42",
      externalMachine: "Second Solo",
      externalRef: "operation-42",
    },
    {
      references: ["ambiguous-8"],
      amount: "10.25",
      settledAt: "2026-07-01T13:00:00.000Z",
      reason: "ambiguous",
    },
    {
      references: ["unknown-9"],
      amount: "5.00",
      settledAt: "2026-07-01T14:00:00.000Z",
      reason: "unmatched",
    },
  ],
};

it.each([
  ["ca-ES", "Cerca"],
  ["ca-ES-valencia", "Busca"],
] as const)(
  "labels the SumUp comparison and filters matched rows by the translated status in %s",
  async (locale, search) => {
    setLocale(locale);
    const refund = result.refundAudit.matches[0]!;
    const refundAudit = {
      ...result.refundAudit,
      exceptions: [
        {
          ...refund,
          reason: "missing_reference",
          processorRef: null,
          providerRefundRef: null,
          paymentRef: "missing-reference",
        },
        { ...refund, reason: "void", paymentRef: "recorded-void" },
      ],
    };
    const api = new DashboardApi("", async () => Response.json({ ...result, refundAudit }));
    const { el } = await mountWidget<LitElement>("dashboard-backup-audit", { api } as never);
    const status = () => el.shadowRoot!.querySelector("wt-combobox")!;
    await expect.poll(() => status()?.label).toBe("Estat");
    expect(el.shadowRoot!.querySelector("section")!.getAttribute("aria-label")).toBe(
      catalanPaymentChecks["payments.backup.title"],
    );
    expect(status().options.find(({ value }) => value === "matched")?.label).toBe("Coincident");
    const table = () => el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    expect.soft(el.shadowRoot!.textContent).toMatch(/1 amb coincid[^·]+ · 2 per comprovar/);
    await expect.poll(() => table().textContent).toContain("Retornat en part abans de comprovar");
    await chooseOption(status(), "matched");
    await expect.poll(() => table().textContent).toContain("Coincident");
    await expect.poll(() => table().textContent).toContain("Retornat abans de comprovar");

    const entry = (ref: string) =>
      [...el.shadowRoot!.querySelectorAll("li")].find((row) => row.textContent?.includes(ref))!;
    for (const ref of ["recorded-42", "ambiguous-8", "unknown-9"]) {
      expect(entry(ref).lastElementChild?.textContent).toContain("comprova-ho a SumUp");
    }
    expect(entry("missing-reference").firstElementChild?.textContent).toContain(
      "Comprova-ho a SumUp",
    );
    expect(entry("recorded-void").firstElementChild?.textContent).toContain(
      "quin resultat consta a SumUp",
    );
    expect(el.shadowRoot!.textContent).toContain("Comprova els motius i les hores");
    await userEvent.click(status().shadowRoot!.querySelector('[role="combobox"]')!);
    const input = status().shadowRoot!.querySelector("input")!;
    expect.soft(input.placeholder).toBe(search);
    await userEvent.fill(input, "unmatchable");
    await expect
      .poll(() => status().shadowRoot!.querySelector(".empty")?.textContent)
      .toBe("Cap resultat");
  },
);

it("shows standalone matches and exceptions, filters paired readers and reads a changed day passively", async () => {
  const changedDay = {
    ...result,
    day: "2026-07-02",
    pairedAudit: { complete: true, matched: 0, toCheck: 0, rows: [] },
  };
  const fetch = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async (path) => new Response(JSON.stringify(path.includes("?day=") ? changedDay : result)),
  );
  const activity = vi.fn();
  const api = new DashboardApi("", fetch, undefined, activity);
  const { el } = await mountWidget<LitElement>("dashboard-backup-audit", { api } as never);
  await expect.poll(() => el.shadowRoot?.textContent).toContain("Backup Solo");
  expect(el.shadowRoot!.textContent).toMatch(/1 Jul 2026 ·\s+Central European Time/);
  for (const text of [
    "operation-7",
    "manual-7",
    "order-7",
    "charge-7",
    "ambiguous-8",
    "unknown-9",
    "recorded-42",
    "order-42",
    "Second Solo",
    "operation-42",
    t("payments.backup.incomplete"),
    t("payments.backup.ambiguous"),
    t("payments.backup.unmatched"),
    t("payments.backup.recorded_unmatched"),
  ])
    expect(el.shadowRoot!.textContent).toContain(text);
  expect(el.shadowRoot!.textContent).toContain("1 matched · 2 to check");
  expect(el.shadowRoot!.textContent).toContain("Check incomplete.");
  const pairedTable = () => el.shadowRoot!.querySelector("wt-data-table")?.shadowRoot;
  const pairedRows = () => [...(pairedTable()?.querySelectorAll("tbody tr") ?? [])];
  await expect.poll(() => pairedRows().length).toBe(2);
  expect(pairedRows()[0]!.textContent).toContain("Terrace reader");
  expect(pairedRows()[0]!.textContent).toContain("Table 6 · bill 41");
  expect(pairedRows()[0]!.textContent).toContain("Refunded at SumUp only");
  expect(pairedRows()[1]!.textContent).toContain("Partly refunded before the check");
  expect(pairedTable()?.querySelector('th[part="column-amount"][data-numeric]')).not.toBeNull();
  expect(pairedRows()[1]!.querySelector("td[data-numeric]")?.textContent).toContain("10.00");
  const status = el.shadowRoot!.querySelector("wt-combobox")!;
  await chooseOption(status, "matched");
  await expect.poll(() => pairedRows().length).toBe(2);
  expect(pairedRows()[0]!.textContent).toContain("Order 42");
  expect(pairedRows()[1]!.textContent).toContain("Refunded before the check");
  await chooseOption(status, "resolved");
  await expect.poll(() => pairedRows()[0]?.textContent).toContain("Resolved");
  await chooseOption(status, "all");
  await expect.poll(() => pairedRows().length).toBe(5);
  await page.getByRole("button", { name: "Customise columns" }).click();
  const choices = pairedTable()!;
  const eyes = [...choices.querySelectorAll<HTMLInputElement>("input[data-column]")];
  expect(eyes.map((eye) => [eye.dataset.column, eye.checked])).toEqual([
    ["bill", true],
    ["reader", true],
  ]);
  await userEvent.click(eyes[1]!.closest("label")!);
  await userEvent.keyboard("{Escape}");
  const day = el.shadowRoot!.querySelector<WtInput>("wt-input")!;
  day.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "2026-07-02" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => fetch.mock.calls.length).toBe(2);
  await expect.poll(() => el.shadowRoot!.textContent).toContain("0 matched · 0 to check");
  expect(el.shadowRoot!.textContent).not.toContain("Check incomplete.");
  expect(pairedRows()).toHaveLength(0);
  expect(fetch.mock.calls[1]![0]).toBe("/management-api/payments/backup-audit?day=2026-07-02");
  expect(new Headers(fetch.mock.calls[0]![1].headers).get("x-waitron-live")).toBe("1");
  expect(new Headers(fetch.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
  expect(activity).not.toHaveBeenCalled();

  el.remove();
  await mountWidget<LitElement>("dashboard-backup-audit", { api } as never);
  await expect.element(page.getByRole("columnheader", { name: "Bill" })).toBeVisible();
  await expect.element(page.getByRole("columnheader", { name: "Reader" })).not.toBeInTheDocument();
});

it("names the zone of a venue on UTC as UTC", async () => {
  const { el } = await mountWidget<LitElement>("dashboard-backup-audit", {
    api: { getBackupAudit: async () => ({ ...result, timeZone: "UTC" }) },
  } as never);
  await expect
    .poll(() =>
      el.shadowRoot?.querySelector(".read-kept-content > p:first-of-type")?.textContent?.trim(),
    )
    .toMatch(/^1 Jul 2026 ·\s+UTC$/);
});

it("keeps a failed read visible and lets the manager retry", async () => {
  const api = {
    getBackupAudit: vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue({ ...result, complete: true, backupMatches: [], backupUnmatched: [] }),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<LitElement>("dashboard-backup-audit", { api } as never);
  await expect
    .poll(() => readPanel(el)?.querySelector("[role=alert]")?.textContent?.trim())
    .toBe(t("payments.backup.load_failed"));
  await userEvent.click(el.shadowRoot!.querySelector("[data-first-read-retry]")!);
  await expect
    .poll(() => el.shadowRoot!.querySelector(".empty-read-message")?.textContent?.trim())
    .toBe(t("payments.backup.empty"));
  expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
});

it.each(["light", "dark"] as const)(
  "frames the sentence for a day with no payments like the empty paired-reader list above it (%s)",
  async (theme) => {
    const empty = {
      ...result,
      pairedAudit: { complete: true, matched: 0, toCheck: 0, rows: [] },
      backupMatches: [],
      backupUnmatched: [],
    };
    const { el } = await mountWidget<LitElement>(
      "dashboard-backup-audit",
      { api: { getBackupAudit: async () => empty } } as never,
      theme,
    );
    await expect.poll(() => el.shadowRoot!.querySelector(".empty-read-message")).toBeTruthy();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const neighbour = () => table.shadowRoot!.querySelector(".empty");
    await expect.poll(neighbour).toBeTruthy();
    const card = el.shadowRoot!.querySelector(".empty-read-message")!.closest("wt-card");
    expect(card).not.toBeNull();
    const frame = card!.shadowRoot!.querySelector(".card")!;
    const drawn = (of: Element) => {
      const { borderTopWidth, borderTopStyle, borderTopColor, backgroundColor } =
        getComputedStyle(of);
      const { left, width } = of.getBoundingClientRect();
      return { borderTopWidth, borderTopStyle, borderTopColor, backgroundColor, left, width };
    };
    expect(drawn(frame)).toEqual(drawn(neighbour()!));
  },
);

it("draws grey shapes until the day's comparison is read, also after picking another day that follows a failed one", async () => {
  let fail!: (error: unknown) => void;
  const getBackupAudit = vi
    .fn()
    .mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)))
    .mockReturnValue(new Promise(() => undefined));
  const api = { getBackupAudit } as unknown as DashboardApi;
  const { el } = await mountWidget<LitElement>("dashboard-backup-audit", { api } as never);
  const shape = () => el.shadowRoot!.querySelector("[data-test=audit-loading] wt-placeholder");
  await expect.poll(shape).toBeTruthy();
  fail({ code: "server.internal" });
  await expect.poll(() => readPanel(el)).toBeTruthy();
  expect(shape()).toBeNull();
  el.shadowRoot!.querySelector<WtInput>("wt-input")!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "2026-07-02" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => getBackupAudit.mock.calls.length).toBe(2);
  await expect.poll(shape).toBeTruthy();
  expect(readPanel(el)).toBeNull();
});

it.each([390, 1280])(
  "puts a later failed read's panel in the page, between Refresh comparison and the greyed comparison it keeps, at %i",
  async (width) => {
    const before = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...before));
    await page.viewport(width, 900);
    const getBackupAudit = vi
      .fn()
      .mockResolvedValueOnce(result)
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(result);
    const api = { getBackupAudit } as unknown as DashboardApi;
    const { el, host } = await mountWidget<LitElement>("dashboard-backup-audit", { api } as never);
    const title = document.createElement("h1");
    host.prepend(title);
    await expect.poll(() => el.shadowRoot!.querySelector("h3")).toBeTruthy();
    const heading = el.shadowRoot!.querySelector("h3");
    const kept = el.shadowRoot!.querySelector(".read-kept-content")!;
    const refresh = el.shadowRoot!.querySelector("wt-button")!;
    expect(getComputedStyle(kept).opacity).toBe("1");
    await userEvent.click(refresh);
    await expect.poll(() => el.shadowRoot!.querySelector("[data-stage=unreachable]")).toBeTruthy();
    const panel = el.shadowRoot!.querySelector("[data-stage=unreachable]")!;
    expect(panel.classList.contains("inline")).toBe(true);
    const box = panel.getBoundingClientRect();
    expect(box.top).toBeGreaterThan(refresh.getBoundingClientRect().bottom);
    const day = kept.querySelector("p")!;
    expect(day.textContent).toContain("1 Jul 2026");
    expect(day.getBoundingClientRect().top).toBeGreaterThan(box.bottom);
    expect(kept.getBoundingClientRect().top).toBeGreaterThanOrEqual(box.bottom);
    expect(el.shadowRoot!.querySelector("h3")).toBe(heading);
    expect(Number(getComputedStyle(kept).opacity)).toBeLessThan(1);
    expect(getComputedStyle(panel).opacity).toBe("1");

    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => getBackupAudit.mock.calls.length).toBe(3);
    const retry = () =>
      el.shadowRoot!.querySelector<HTMLElement & { loading: boolean }>("[data-first-read-retry]")!;
    await expect.poll(() => retry().loading).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(retry());

    await userEvent.keyboard("{Enter}");
    await expect.poll(retry).toBeNull();
    await expect.poll(() => document.activeElement).toBe(title);
    expect(el.shadowRoot!.querySelector("h3")).toBe(heading);
    expect(getComputedStyle(kept).opacity).toBe("1");
  },
);

it("leaves a gap between the day and Refresh comparison", async () => {
  const api = { getBackupAudit: async () => result } as unknown as DashboardApi;
  const { el } = await mountWidget<LitElement>("dashboard-backup-audit", { api } as never);
  await expect.poll(() => el.shadowRoot!.querySelector("h3")).toBeTruthy();
  const day = el.shadowRoot!.querySelector("wt-input")!.getBoundingClientRect();
  const refresh = el.shadowRoot!.querySelector("wt-button")!.getBoundingClientRect();
  expect(refresh.top - day.bottom).toBeCloseTo(8, 0);
});

it.each(
  (["en", "es"] as const).flatMap((locale) =>
    (["light", "dark"] as const).flatMap((theme) =>
      [390, 1200].map((width) => ({ locale, theme, width })),
    ),
  ),
)("renders the backup comparison at $width in $locale/$theme", async ({ locale, theme, width }) => {
  setLocale(locale);
  await page.viewport(width, 900);
  const { el, host } = await mountWidget<LitElement>(
    "dashboard-backup-audit",
    { api: { getBackupAudit: async () => result } } as never,
    theme,
  );
  await expect.poll(() => el.shadowRoot?.textContent).toContain("Backup Solo");
  await expectNoA11yViolations(host);
  expect(host.scrollWidth).toBeLessThanOrEqual(width);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  const pairedScroll = table.shadowRoot!.querySelector('[role="region"]')!;
  expect(pairedScroll.scrollWidth).toBeLessThanOrEqual(pairedScroll.clientWidth);
  const amount = document.createRange();
  amount.selectNodeContents(pairedScroll.querySelector("tbody td[data-align=end]")!);
  expect(amount.getClientRects()).toHaveLength(1);
  await page.screenshot({
    path: `__screenshots__/a949-refunds/${locale}-${theme}-${width}.png`,
    fullPage: true,
  });
});

it("shows refund identity, evidence labels and checked times separately from backup payments", async () => {
  const row = result.refundAudit.matches[0]!;
  const refundAudit = {
    ...result.refundAudit,
    agreements: [{ ...row, reason: "amount_agreement" }],
    exceptions: [
      { ...row, reason: "not_found" },
      { ...row, reason: "not_checked" },
      {
        ...row,
        reason: "missing_reference",
        processorRef: null,
        providerRefundRef: null,
        providerAt: null,
        localAt: null,
      },
      { ...row, reason: "void", providerAt: null, localAt: null },
    ],
    outside: [{ ...row, reason: "outside" }],
  };
  const { el } = await mountWidget<LitElement>("dashboard-backup-audit", {
    api: { getBackupAudit: async () => ({ ...result, refundAudit }) },
  } as never);
  await expect.poll(() => el.shadowRoot?.textContent).toContain("refund-r");
  for (const text of [
    "Confirmed refund matches",
    "Unverified agreements",
    "Refunds to check",
    "Recorded outside this comparison",
    "Provider detail not found",
    "Provider checked",
    "Local record",
    "SumUp record",
    "Refund not checked against SumUp yet",
    "Date unknown",
    "No reference: check in SumUp. Entries may describe the same refund.",
  ])
    expect(el.shadowRoot!.textContent).toContain(text);
});

it("leaves out what a backup match or refund never recorded and drops the incomplete note once the refunds are complete", async () => {
  const sparse = {
    ...result,
    backupMatches: [{ ...result.backupMatches[0]!, externalMachine: null, externalRef: null }],
    backupUnmatched: [],
    refundAudit: {
      ...result.refundAudit,
      complete: true,
      matches: [],
      exceptions: [
        {
          reason: "confirmed",
          processorRef: "charge-x",
          providerRefundRef: null,
          paymentRef: "payment-x",
          workingOrderId: "order-x",
          externalMachine: null,
          externalRef: null,
          providerAmount: null,
          localAmount: "3.10",
          providerAt: null,
          localAt: null,
          charge: { amount: "12.00", settledAt: "2026-07-01T11:00:00.000Z" },
        },
      ],
    },
  };
  const api = new DashboardApi("", async () => new Response(JSON.stringify(sparse)));
  const { el } = await mountWidget<LitElement>("dashboard-backup-audit", { api } as never);
  await expect.poll(() => el.shadowRoot?.textContent).toContain("manual-7");
  const words = el.shadowRoot!.textContent!.replace(/\s+/g, " ");
  expect(words).not.toContain(`${t("payments.backup.machine")}:`);
  expect(words).not.toContain(`${t("payments.backup.operation")}:`);
  expect(words).not.toContain(t("payments.refunds.incomplete"));
  const exception = [...el.shadowRoot!.querySelectorAll("li")].find((li) =>
    li.textContent!.includes("payment-x"),
  )!;
  const lines = [...exception.querySelectorAll("p")].map((p) =>
    p.textContent!.replace(/\s+/g, " ").trim(),
  );
  expect(lines).toContain(t("payments.refunds.unknown_date"));
  expect(lines.some((line) => line.startsWith(`${t("payments.refunds.charge")} ·`))).toBe(true);
  expect(lines.some((line) => line.startsWith(`${t("payments.refunds.provider")}:`))).toBe(false);
  expect(lines.find((line) => line.startsWith(`${t("payments.refunds.local")}:`))).toMatch(
    /3[.,]10$/,
  );
});
