import { css, html, nothing } from "lit";
import { navigationGuardFor } from "@waitron/ui";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import type { AlertView } from "../api/servers-api.js";
import { alertWords } from "@waitron/dashboard-kit";
import { MISSING } from "../i18n/alert-messages.js";
import { alertMessage } from "../i18n/alerts.js";
import { fill, t } from "../i18n/t.js";
import { stillOpen, type AlertArrivals } from "../state/alert-arrivals.js";
import {
  filingCaseLink,
  openFilingCaseIds,
  renderFilingCaseSentence,
  wholeTimesText,
} from "./alert-format.js";

export type AlertToastNotice = {
  arrivals: readonly AlertView[];
  messageAlert: AlertView | undefined;
  tone: "info" | "error";
};

export const alertToastStyles = css`
  wt-toast[data-test="alert-toast"] a {
    color: var(--wt-color-primary-text);
  }
  .filing-case-action {
    box-sizing: border-box;
    padding-inline: var(--wt-space-2);
  }
  @media (max-width: 48rem) {
    .filing-case-action {
      padding-block-end: var(--wt-space-1);
    }
  }
`;

function openFilingCaseHref(
  alert: AlertView,
  openIds: ReadonlySet<unknown>,
  canOpen: (screen: string) => boolean,
) {
  return filingCaseLink(alert, openIds, canOpen, { requireListedSummary: true })?.href;
}

function makeAlertToastNotice(
  arrivals: readonly AlertView[],
  alerts: readonly AlertView[],
  canOpen: (screen: string) => boolean,
): AlertToastNotice {
  const [first, second] = arrivals;
  let messageAlert = arrivals.length === 1 ? first : undefined;
  if (arrivals.length === 2 && first && second) {
    const [summary, incident] = first.kind === "ongoing" ? [first, second] : [second, first];
    const openIds = openFilingCaseIds(alerts);
    const href = openFilingCaseHref(summary, openIds, canOpen);
    if (
      summary.kind === "ongoing" &&
      incident.kind === "event" &&
      href &&
      href === openFilingCaseHref(incident, openIds, canOpen)
    ) {
      messageAlert = incident;
    }
  }
  return {
    arrivals,
    messageAlert,
    tone: arrivals.some((alert) => alert.severity === "error") ? "error" : "info",
  };
}

/** The pop-up after a read of the alerts: of what has arrived, or else of those it told that are still
 * open; the same notice while none has gone. */
export function nextAlertToast(
  notice: AlertToastNotice | null,
  arrivals: AlertArrivals,
  alerts: readonly AlertView[],
  canOpen: (screen: string) => boolean,
): AlertToastNotice | null {
  const arrived = arrivals.next(alerts);
  if (arrived.length > 0) return makeAlertToastNotice(arrived, alerts, canOpen);
  if (notice === null) return null;
  const left = stillOpen(notice.arrivals, alerts);
  if (left.length === 0) return null;
  return left.length === notice.arrivals.length &&
    left.every((alert, index) => alert === notice.arrivals[index])
    ? notice
    : makeAlertToastNotice(left, alerts, canOpen);
}

export function alertToastView({
  notice,
  held,
  alerts,
  canOpen,
  activate,
  close,
  dismiss,
}: {
  notice: AlertToastNotice | null;
  held: boolean;
  alerts: readonly AlertView[];
  canOpen: (screen: string) => boolean;
  activate: (event: Event) => void;
  close: (event: Event) => void;
  dismiss: (notice: AlertToastNotice) => void;
}) {
  const messageAlert = notice?.messageAlert;
  const message = messageAlert
    ? messageAlert.code === "bill.returned_payment_conflict" &&
      Array.isArray(messageAlert.params.lines)
      ? alertWords(MISSING, {})
      : wholeTimesText(alertMessage(messageAlert.code, messageAlert.params))
    : notice === null
      ? ""
      : fill("alerts.toast_many", { count: String(notice.arrivals.length) });
  const href = messageAlert && openFilingCaseHref(messageAlert, openFilingCaseIds(alerts), canOpen);
  return html`<wt-toast
    data-test="alert-toast"
    .open=${notice !== null}
    .held=${held}
    .message=${message}
    tone=${notice?.tone ?? "info"}
    close-label=${t("action.close")}
    @wt-activate=${activate}
    @wt-close=${close}
    >${
      notice && href
        ? html`<span class="filing-case-action" slot="action"
            >${renderFilingCaseSentence(
              { message: "alerts.incident_filing_case", href },
              (href, label) =>
                itemEditLink({
                  test: "alert-filing-case",
                  href,
                  disabled: false,
                  content: html`${label}`,
                  open: async () => {
                    if ((await navigationGuardFor(window)?.write(href)) === "proceeded")
                      dismiss(notice);
                  },
                }),
            )}</span
          >`
        : nothing
    }</wt-toast
  >`;
}
