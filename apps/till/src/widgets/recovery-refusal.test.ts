import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { fakeGiveBackApi, SCOPE } from "./give-back-dialog.test-helpers.js";
import { recoveryRefusalOf } from "./recovery-refusal.js";
import { payRefusalOf, refusalText } from "./pay-refusal.js";
import { GiveBackSession } from "../state/give-back.js";
import { refusalOf } from "../state/bill-payment.js";
import type { TillPresentedPayDialog } from "./presented-pay-dialog.js";
import "./presented-pay-dialog.js";
import "./bill-pay-dialog.js";
import "./bill-refund-dialog.js";
import type { TillGiveBackDialog } from "./give-back-dialog.js";
import "./give-back-dialog.js";
import "./cancel-credit-dialog.js";

let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

for (const locale of ["en", "es"] as const) {
  it(`does not claim a charge for an ordinary payment-check refusal in ${locale}`, async () => {
    setLocale(locale);
    const { el } = await mountWidget<TillPresentedPayDialog>("till-presented-pay-dialog", {
      open: true,
      amount: "35.00",
      takesCash: true,
      refusal: { code: "storage.disk_full", recoveryUrl: "/check-card-payments" },
    });
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
    ).toBe(t("sale.disk_full"));
  });

  it.each([
    ["disk_full", "sale.charged_disk_full"],
    ["clock_unusable", "bill_pay.charged_clock_unusable"],
    ["other", "recovery.charged"],
  ] as const)(`offers signed-in card-payment recovery in ${locale} for %s`, async (reason, key) => {
    setLocale(locale);
    const { el } = await mountWidget<TillPresentedPayDialog>("till-presented-pay-dialog", {
      open: true,
      amount: "35.00",
      takesCash: true,
      refusal: {
        code: "sale.charged_not_recorded",
        reason,
        recoveryUrl: "/check-card-payments",
      },
    });
    const actions = el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      "wt-form-actions",
    )!;
    expect(actions.error).toBe(t(key));
    const link = el.shadowRoot!.querySelector<HTMLAnchorElement>("a[data-recovery]")!;
    expect(link.getAttribute("href")).toBe("/check-card-payments");
    expect(link.textContent).toBe(t("bill_pay.card_recovery_open"));
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
  });

  it.each([false, true])(
    `offers module recovery in ${locale} while preserving charged=%s`,
    async (charged) => {
      setLocale(locale);
      const refusal = refusalOf({
        code: charged ? "sale.charged_not_recorded" : "sif.allocation_invalid",
        reason: charged ? "issuance_refused" : "conflict_requires_administrator",
        recoveryUrl: "/recovery/fiscal-conflict",
      });
      const { el } = await mountWidget<TillPresentedPayDialog>("till-presented-pay-dialog", {
        open: true,
        amount: "35.00",
        tableName: "Table 4",
        takesCash: true,
        refusal,
      });
      const link = el.shadowRoot!.querySelector<HTMLAnchorElement>("a[data-recovery]");
      expect(link).not.toBeNull();
      expect(link!.getAttribute("href")).toBe("/recovery/fiscal-conflict");
      expect(link!.target).toBe("_blank");
      expect(link!.rel).toBe("noopener");
      expect(link!.textContent).toBe(t("recovery.open"));
      const actions = el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-form-actions",
      )!;
      expect(actions.error).toContain(t("recovery.issuance_stopped"));
      if (charged) expect(actions.error).toContain(t("recovery.charged"));
    },
  );
}

it.each([
  "/api/secret",
  "https://elsewhere.test/recovery",
  "//elsewhere.test/recovery",
  "/../api/secret",
  "/recovery?key=secret",
  "javascript:alert(1)",
  "\\\\elsewhere.test/recovery",
])("does not turn an unsafe recovery destination into a link: %s", async (recoveryUrl) => {
  const { el } = await mountWidget<TillPresentedPayDialog>("till-presented-pay-dialog", {
    open: true,
    amount: "35.00",
    takesCash: true,
    refusal: refusalOf({ code: "sif.allocation_invalid", recoveryUrl }),
  });
  expect(el.shadowRoot!.querySelector("a[data-recovery]")).toBeNull();
});

const dialogCases = [
  {
    tag: "till-bill-pay-dialog",
    props: {
      balance: {
        workingOrderId: "bill",
        status: "open",
        total: "35.00",
        received: "0.00",
        reserved: "0.00",
        outstanding: "35.00",
        tips: "0.00",
        payments: [],
      },
      lines: [],
      way: "items",
    },
  },
  {
    tag: "till-bill-refund-dialog",
    props: {
      payment: {
        id: "payment",
        submissionId: "submission",
        kind: "contribution",
        shareOf: null,
        method: "cash",
        entry: null,
        applied: "35.00",
        tip: "0.00",
        tendered: "35.00",
        change: "0.00",
        state: "received",
        createdAt: "2026-10-16T12:40:00Z",
        receivedAt: "2026-10-16T12:40:00Z",
        refunds: [],
      },
      reasons: [],
    },
  },
  { tag: "till-cancel-credit-dialog", props: { invoiceNumber: "A/1", amount: "35.00" } },
];
it.each(dialogCases)("keeps recovery available for $tag", async ({ tag, props }) => {
  setLocale("en");
  const { el } = await mountWidget<
    HTMLElement & { open: boolean; refusal: ReturnType<typeof refusalOf> }
  >(tag, {
    ...props,
    open: true,
    refusal: refusalOf({
      code: "sif.allocation_invalid",
      recoveryUrl: "/recovery/fiscal-conflict",
    }),
  });
  expect(el.shadowRoot!.querySelector("a[data-recovery]")?.getAttribute("href")).toBe(
    "/recovery/fiscal-conflict",
  );
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
  ).toContain(t("recovery.issuance_stopped"));
});

it("keeps recovery available for till-give-back-dialog", async () => {
  setLocale("en");
  const api = fakeGiveBackApi();
  api.readGiveBack.mockRejectedValue({
    code: "sif.allocation_invalid",
    recoveryUrl: "/recovery/fiscal-conflict",
    status: 409,
  });
  const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
    api,
    session: new GiveBackSession(SCOPE, api),
    saleId: "sale-1",
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("a[data-recovery]")?.getAttribute("href")).toBe(
      "/recovery/fiscal-conflict",
    ),
  );
  expect(
    el.shadowRoot!.querySelector('[data-receipt-read-error] [role="alert"]')?.textContent?.trim(),
  ).toBe(t("recovery.issuance_stopped"));
});

it.each([
  null,
  undefined,
  "failure",
  { code: 42, recoveryUrl: "/recovery" },
  { code: "refused", recoveryUrl: false },
  { code: "refused", recoveryUrl: "/api/secret" },
])("ignores a malformed recovery refusal: %j", (value) => {
  expect(recoveryRefusalOf(value)).toBeUndefined();
});

it("a till refusal shown on Pay keeps its recovery page, the other machine's card and its cause", () => {
  setLocale("en");
  const refusal = payRefusalOf(
    {
      code: "sale.charged_not_recorded",
      recoveryUrl: "/check-card-payments",
      reason: "clock_unusable",
      manualCard: true,
    },
    "The banner's words",
  );
  expect(refusal).toEqual({
    code: "sale.charged_not_recorded",
    text: "The banner's words",
    recoveryUrl: "/check-card-payments",
    reason: "clock_unusable",
    manualCard: true,
  });
  expect(refusalText(refusal)).toBe(t("bill_pay.charged_clock_unusable"));
});

it("a till refusal shown on Pay drops a recovery page outside the dashboard and keeps its words", () => {
  expect(payRefusalOf({ code: "refused", recoveryUrl: "/api/secret" }, "Its words")).toEqual({
    code: "refused",
    text: "Its words",
  });
});
