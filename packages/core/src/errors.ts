// Makes this file a module, so the block below augments "@waitron/shared" rather than declaring
// a new ambient module of that name.
import "@waitron/shared";
import type { CorrectionAdmission } from "@waitron/fiscal";
import type { ReissueRefusal } from "./record-reissue.js";

/**
 * packages/core's error codes, added to the shared registry by declaration merging (see the note
 * atop packages/shared/src/errors.ts). `scripts/errors-reachable.test.ts` checks that this file
 * stays reachable from the package's `index.ts`.
 */
declare module "@waitron/shared" {
  interface ErrorParams {
    "sale.correction_amount_invalid": Record<string, never>;
    /** `nothing_to_reverse`: a back-out (`CorrectionSelection.backOut`) of an invoice with no
     * deduction line left to reverse. */
    "sale.correction_scope_invalid": {
      reason: "empty" | "missing" | "duplicate" | "nothing_to_reverse";
    };
    "sale.correction_history_unusable": Record<string, never>;
    "sale.correction_breakdown_invalid": Record<string, never>;
    "sale.correction_approval_invalid": {
      invoiceCorrectionId: string;
      reason:
        | "not_found"
        | "not_open"
        | "other_sale"
        | "over_amount"
        | "backed_out"
        | "no_advance_refund"
        | "not_to_zero";
    };
    /** A whole credit filed on a reopened bill's authority (`authorizeReopenedCredit`) that is
     * partial (`not_whole`), whose `reopenedBillId` is not an open bill reopened from the
     * credited ticket's bill (`no_reopened_bill`), or that does not hold a copy of each of that
     * bill's lines but those taken off it (`removedLine`) (`dishes_missing`). Refused before a
     * number is allocated. */
    "sale.correction_reopen_invalid": {
      saleId: string;
      reopenedBillId: string;
      reason: "not_whole" | "no_reopened_bill" | "dishes_missing";
    };
    /** A correction filed on a bill reopening's authority (`authorizeReopening`) whose reopening is
     * closed or unknown (`not_open`), is of a bill that invoice does not stand for (`other_bill`),
     * or started from a version since restated, or for a whole credit from a version of another
     * invoice (`not_latest_version`). Refused before a number is allocated. */
    "sale.correction_reopening_invalid": {
      saleId: string;
      reopeningId: string;
      reason: "not_open" | "other_bill" | "not_latest_version";
    };
    /** A customer's documents asked for in the name of a bill's waiting customer (`waitingCustomerOf`)
     * with nobody waiting there, or for another bill, invoice or customer than the one waiting.
     * Refused before a number is allocated. */
    "sale.waiting_customer_invalid": { workingOrderId: string };
    "sale.correction_not_admitted": {
      reason:
        | Extract<CorrectionAdmission, { eligible: false }>["reason"]
        | "missing_lines"
        | "filed_figures_unreadable"
        | "filed_figures_changed"
        | "credit";
    };
    /** A receipt `recordReissue` will not make a full invoice, or a full invoice
     * `recordCustomerReissue` will not move, refused before a number is taken, or
     * rolled back with it. `already_reissued` names the full invoice made from it. */
    "sale.reissue_not_admitted": { saleId: string; reason: ReissueRefusal; invoiceSaleId?: string };
    /** A tender still has `settledAt: null`, so `settleSale` settles nothing and the sale stays
     * retryable. `recordSale`'s immediate settlement runs the same `settleSale`. */
    "sale.tender_unsettled": { deviceId: string | null; saleId: string; unsettledCount: number };
    /** Every tender has settled, but `sum(amount) = total + sum(corrections) + sum(tip_amount)`
     * does not hold, where the corrections are the signed totals of the correctives
     * `correctivesOf` lists. Fires on overpayment as well as shortfall. The `sale_settlements_check_coverage`
     * trigger checks the same identity. */
    "sale.tender_shortfall": {
      deviceId: string | null;
      saleId: string;
      due: string;
      charged: string;
    };
    /** `seriesId` names no row in `invoice_series`. */
    "sale.series_not_found": { seriesId: string };
    /** The series belongs to a different node. A series belongs to exactly one node: allocating
     * from another node's series would let two chains issue from one counter, which no constraint
     * downstream can detect. */
    "sale.series_wrong_node": { seriesId: string; expected: string; actual: string };
    /** The series is the wrong kind for the operation: `recordSale` demands `standard`, or `full`
     * for a sale naming a customer; `recordCorrection` demands `corrective`,
     * or `full_corrective` with `fullInvoice`; `recordReplacement` demands `corrective`, or `full_corrective` when the original names a customer. Corrective invoices
     * are numbered in their own series (RD 1619/2012 art. 6.1.a). */
    "sale.series_wrong_purpose": { seriesId: string; expected: string; actual: string };
    /** The series is retired: a restore retired it and opened a replacement, so numbering from it
     * would re-issue an invoice identity the tax agency may already hold. */
    "sale.series_retired": { seriesId: string; retiredAt: string };
    "fiscal.taxpayer_domicile_missing": Record<string, never>;
    /** The invoice cannot take the correction asked for. Without `fullInvoice`, the invoice names
     * a customer. With `fullInvoice`, the invoice names nobody, is not an F1 or the replacement
     * of one, or a whole-invoice credit states no `reason`. With or without it, a `reason` that is
     * none of "article_80", "other" and "other_if_restated"; "other" or "other_if_restated" on a
     * receipt's correction; or "other" on a full
     * invoice's correction that is not a whole credit and files no restatement. From `recordCustomerCorrection`, the invoice names nobody or its latest version
     * stands at zero. */
    "sale.correction_unsupported": { saleId: string };
    /** Thrown by `recordReplacement` when the invoice already has a replacement, and by
     * `recordCorrection` when the correction it `repeats` was already issued again. Refused before a
     * number is allocated. */
    "sale.replacement_not_first": { saleId: string };
    /** Thrown by `recordCustomerCorrection` when the customer it names is not `sameCustomer` with
     * the one the invoice's latest version names. Refused before a number is allocated. */
    "sale.customer_different": { saleId: string };
    /** Thrown by `recordCustomerCorrection` when the invoice already holds a correction by
     * differences, which no restatement may follow. Refused before a number is allocated. */
    "sale.customer_fix_after_difference": { saleId: string };
    /** Thrown by `recordCustomerCorrection` when the customer and address it names, as it would
     * store them, are those the invoice's latest version already names. Refused before a number is
     * allocated. */
    "sale.customer_unchanged": { saleId: string };
    /** Thrown by `recordCorrection` when a negative correction would take the invoice below zero:
     * `remaining` is the invoice's total net of the corrections already recorded against it, and
     * `correction` is the amount the row would store, rounded to the cent. A correction down to
     * exactly zero, and any positive one, is accepted. Refused before a number is allocated.
     * `workingOrderId` is the reopened bill whose close was refused so, when it was one. */
    "sale.correction_exceeds_total": {
      saleId: string;
      remaining: string;
      correction: string;
      workingOrderId?: string;
    };
    /** Thrown by `recordCorrection` for a whole-invoice credit (`wholeInvoice`) whose `correction`,
     * at the cent, is not minus `invoiceTotal` net of its `correctionCount` corrective invoices;
     * when there are any, also when that is zero (unless `returnedCredit` leaves a rate to correct
     * on a reopening's close) or the lines differ from that answer's or `standingCredit`'s in what `standingFor`
     * compares. Refused before a number is allocated. */
    "sale.correction_not_whole": {
      saleId: string;
      invoiceTotal: string;
      correctionCount: number;
      correction: string;
    };
    /** Thrown by `recordCorrection` for a whole-invoice credit whose lines at `rate`, summed at the
     * cent, are not what the copied breakdown files there: `linesBase` (their line totals) against
     * `breakdownBase`, or `linesGross` (their gross amounts, a line stating none counted as none)
     * against `breakdownGross`, its base plus tax. Both breakdown params are `"0"` at a rate it does
     * not file; `linesGross` is `null`, and not compared, when no line at `rate` states a gross. The
     * stored lines would disagree with the record. Refused before a number is allocated. */
    "sale.correction_lines_mismatch": {
      saleId: string;
      rate: string;
      linesBase: string;
      breakdownBase: string;
      linesGross: string | null;
      breakdownGross: string;
    };
    /** Thrown by `recordCorrection` when the corrective line `lineNo` names, as the line it
     * reverses or adjusts, `correctsLineId`, which is neither a line of the invoice `saleId` being
     * corrected nor one an earlier correction of it added; a whole credit of an invoice already
     * holding corrections refuses such a line with `sale.correction_not_whole` instead. Refused
     * before a number is allocated. */
    "sale.correction_line_not_on_invoice": {
      saleId: string;
      lineNo: number;
      correctsLineId: string;
    };
    /** Thrown by `recordCorrection` for a whole-invoice credit (`wholeInvoice`) of an invoice
     * nothing corrects yet whose lines do not reverse the invoice `saleId` line for line. `reason` says which: credit line `lineNo` names
     * no invoice line (`names_no_line`), names invoice line `correctsLineId` that an earlier credit
     * line already named (`names_line_twice`), or is not that line exactly reversed — same product,
     * minus its quantity, minus its line total (`not_exact_reversal`); or no credit line names
     * invoice line `correctsLineId` (`leaves_line_unnamed`, `lineNo` null). Refused before a
     * number is allocated. */
    "sale.correction_line_not_reversed": {
      saleId: string;
      reason: "names_no_line" | "names_line_twice" | "not_exact_reversal" | "leaves_line_unnamed";
      lineNo: number | null;
      correctsLineId: string | null;
    };
    /** Thrown by `recordSale` and `recordCorrection`: the translation of
     * `sales_series_invoice_number_key`'s unique violation, so the number the series allocated is
     * already a sale's in that series. */
    "sale.number_reused": { seriesId: string; invoiceNumber: number };
    "sale.not_found": { saleId: string };
    /** Thrown by `recordVoid` for a sale that already has a `sale_voids` row: the translation of
     * `sale_voids_sale_id_key`'s unique violation, which is the control against double-voiding. */
    "sale.already_voided": { saleId: string };
    /** Thrown by `settleSale` when the sale is already settled, whichever check catches it: the
     * read of `sale_settlements` before writing, the `tenders_reject_post_settlement` trigger, or
     * the `sale_settlements_sale_key` unique violation. */
    "sale.already_settled": { saleId: string };
    /** A voided sale cannot be settled or corrected. Each path refuses it before
     * writing. A second void instead raises `sale.already_voided`. */
    "sale.voided": { saleId: string };
    /** A sale with no named customer (a simplified invoice) whose total is over the fiscal
     * regime's `simplifiedInvoiceLimit`. Thrown by `refuseOverSimplifiedLimit` before anything
     * commits or money moves: by `recordSale`, on the base plus VAT it files, and by the till's paths
     * where a basket or bill is entered, grown or paid. Both amounts are decimal strings. */
    "sale.total_exceeds_simplified_limit": { total: string; limit: string };
    /** A full invoice's customer the record could not carry: a tax ID rejected by its country,
     * a blank or overlong legal name, or a missing postal address. No personal value is carried. */
    "counterparty.invalid": {
      field: "taxId" | "legalName" | "address" | "identifierType" | "identifierCountryCode";
    };
    /** A VAT breakdown's bases and taxes, summed and compared by value, do not equal the total; a
     * chained record that disagrees with its own total cannot be repaired. Thrown before anything
     * is written: by `recordSale` for a supplied breakdown, compared as given and at the cent; and
     * by `recordSale` and `recordCorrection` for a breakdown derived from
     * the lines, compared at the cent and only when a line total is past the cent; and by
     * `recordCorrection` for a whole-invoice credit's copied breakdown, at the cent. From an
     * at-the-cent comparison, both params are the at-the-cent values. */
    "sale.total_mismatch": { declaredTotal: string; breakdownTotal: string };
    /** Never thrown: the write paths build it from a failed `FiscalBackend.checkIntegrity` and
     * record it as an incident. One code whatever issues the regime reported. */
    "chain.verification_failed": {
      deviceId: string | null;
      /** Every issue from one check, in one incident: `incidents_open_dedup` allows one open
       * incident per (source, device, code, sale, bill), so one row per issue would keep only the first. */
      issues: Array<{
        /** The module's own issue code — e.g. `predecessor-hash-mismatch` — never itself a
         * translation key: it is regime-specific and not registered on this shared surface. */
        issueCode: string;
        recordId: string | null;
        /** Carried verbatim, never re-rendered into prose. */
        issueParams: Record<string, unknown>;
      }>;
    };
  }
}
