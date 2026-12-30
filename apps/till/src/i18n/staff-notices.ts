import { formatMoney, safeModeParts, partList } from "@waitron/shared";
import { a4HoldCodes, type A4HoldCode } from "../api/invoice-delivery-api.js";
import type { StaffNotice } from "../api/device-session-api.js";
import { currentLocale, clockTime, countText, t } from "./t.js";

const TELL_MANAGER = "staff_notice.tell_manager";

const FIXED = {
  "clock.unusable": "staff_notice.clock.unusable",
  "storage.space_low": "staff_notice.storage.space_low",
  "clock.check_time": "staff_notice.clock.check_time",
  "venue.sells_elsewhere": "staff_notice.venue.sells_elsewhere",
} as const;

/** The causes of a wait the till words; any other is unknown. */
const WAIT_CAUSES = {
  start: "staff_notice.clock.unconfirmed",
  clock_jumped: "staff_notice.clock.unconfirmed_jumped",
  future_date_refused: "staff_notice.clock.unconfirmed_future_date",
  identity_change: "staff_notice.clock.unconfirmed_identity_change",
} as const;

function unknownText(): { main: string; hint: string } {
  return { main: t("staff_notice.unknown"), hint: "" };
}

export function officePrinterHoldText(printer: string, hold: string): string {
  if (hold === "paper_out")
    return t("invoice.office_paper_out").replace("{printer}", () => printer);
  if (!(a4HoldCodes as readonly string[]).includes(hold))
    return t("invoice.delivery_held_no_reason");
  return t("invoice.office_hold")
    .replace("{reason}", () => t(`invoice.delivery_hold_${hold as A4HoldCode}`))
    .replace("{printer}", () => printer);
}

/** The clock stops a person at a till can lift with "Check the time" while the box offers it. */
const CHECKABLE: ReadonlySet<string> = new Set(["clock.unusable", "clock.unconfirmed"]);

/** Whether `notice` is a clock stop whose hint is "Check the time" while `checkTime` is set. */
export function checksTime(notice: Pick<StaffNotice, "code">, checkTime: boolean): boolean {
  return checkTime && CHECKABLE.has(notice.code);
}

/** A notice's words in the till's current language: its main words and the hint after " · ". A
 * code the till has no words for, or params it cannot word, is worded as unknown. */
export function staffNoticeText(
  notice: Pick<StaffNotice, "code" | "params">,
  checkTime = false,
): {
  main: string;
  hint: string;
} {
  const { code, params } = notice;
  if (code === "card.not_charged" || code === "card.overpaid" || code === "card.shortfall") {
    const { bill, amount, difference } = params;
    const valid = (value: unknown): value is string =>
      typeof value === "string" && /^\d+(?:\.\d{1,2})?$/.test(value);
    if (
      typeof bill !== "string" ||
      !valid(difference) ||
      (code === "card.not_charged" && !valid(amount))
    )
      return unknownText();
    const text = t(`staff_notice.${code}`)
      .replace("{difference}", () => formatMoney(difference, currentLocale()))
      .replace("{amount}", () => (valid(amount) ? formatMoney(amount, currentLocale()) : ""));
    return { main: bill + " · " + text, hint: "" };
  }
  if (notice.code === "box.safe_mode") {
    const names = typeof params.parts === "string" ? params.parts.split(",") : [];
    const off = safeModeParts.filter((part) => names.includes(part));
    if (!off.length) return { main: t("staff_notice.box.safe_mode"), hint: "" };
    const shown = off.filter((part) => part !== "cloud" || off.length === 1);
    const list = partList(
      shown.map((part) => t(`staff_notice.box.without.${part}`)),
      t("staff_notice.box.join"),
    );
    return {
      main: t("staff_notice.box.safe_mode"),
      hint: t("staff_notice.box.safe_mode_hint").replace("{off}", list),
    };
  }
  if (notice.code === "print_job.drawer_expired") {
    return { main: t("staff_notice.print_job.drawer_expired"), hint: "" };
  }
  if (notice.code === "invoice_delivery.office_print") {
    const { printer, reason, hold } = notice.params;
    if (typeof printer !== "string" || printer === "") return unknownText();
    const named = (key: Parameters<typeof t>[0]) => t(key).replace("{printer}", () => printer);
    if (reason === "failed")
      return { main: named("staff_notice.invoice_delivery.office_failed"), hint: "" };
    if (reason === "uncertain" || reason === "uncertain_held")
      return { main: named("staff_notice.invoice_delivery.office_uncertain"), hint: "" };
    return {
      main:
        typeof hold === "string"
          ? t("staff_notice.invoice_delivery.office_held")
          : named("staff_notice.invoice_delivery.office_print"),
      hint: typeof hold === "string" ? officePrinterHoldText(printer, hold) : "",
    };
  }
  if (notice.code === "clock.device_wrong") {
    return {
      main: t("staff_notice.clock.device_wrong"),
      hint: "",
    };
  }
  if (notice.code === "storage.disk_full") {
    // Its "Tell a manager" is the owner's stated exception to never sending the person elsewhere: a
    // waiter at a stopped till has no step of their own (2026-10-28, A1127 Q4).
    return { main: t("staff_notice.storage.disk_full"), hint: t(TELL_MANAGER) };
  }
  if (Object.hasOwn(FIXED, notice.code)) {
    return {
      main: t(FIXED[notice.code as keyof typeof FIXED]),
      hint: checksTime(notice, checkTime) ? t("staff_notice.check_time") : "",
    };
  }
  if (notice.code === "clock.unconfirmed") {
    const { agreed, cause } = notice.params;
    if (agreed !== 0 && agreed !== 1) return unknownText();
    if (typeof cause !== "string" || !Object.hasOwn(WAIT_CAUSES, cause)) return unknownText();
    return {
      main: t(WAIT_CAUSES[cause as keyof typeof WAIT_CAUSES]).replace("{agreed}", String(agreed)),
      hint: checksTime(notice, checkTime) ? t("staff_notice.check_time") : "",
    };
  }
  if (notice.code === "printer.jobs_waiting") {
    const { printer, since } = notice.params;
    if (typeof printer !== "string" || printer === "") return unknownText();
    if (typeof since !== "string" || Number.isNaN(Date.parse(since))) return unknownText();
    // A function replacement keeps a name such as "$&" as it is written.
    return {
      main: t("staff_notice.printer.jobs_waiting").replace("{printer}", () => printer),
      hint: t("staff_notice.since").replace("{time}", () => clockTime(Date.parse(since))),
    };
  }
  if (notice.code === "station.no_output") {
    const { station } = notice.params;
    if (typeof station !== "string" || station === "") return unknownText();
    return {
      main: t("staff_notice.station.no_output").replace("{station}", () => station),
      hint: "",
    };
  }
  if (notice.code === "printer.ticket_failed") {
    const { printer } = notice.params;
    if (typeof printer !== "string" || printer === "") return unknownText();
    return {
      main: t("staff_notice.printer.ticket_failed").replace("{printer}", () => printer),
      hint: "",
    };
  }
  if (notice.code === "fiscal.records_unsent") {
    const { count, held } = notice.params;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1) return unknownText();
    return {
      main: countText(
        count,
        "staff_notice.fiscal.records_unsent",
        "staff_notice.fiscal.records_unsent_one",
      ),
      // A held record waits for a person to resolve its filing case, so it is not retried.
      hint: t(held === 0 ? "staff_notice.retried" : "staff_notice.check_fiscal_filing"),
    };
  }
  return unknownText();
}
