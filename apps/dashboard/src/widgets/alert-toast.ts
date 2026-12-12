import { css, html, nothing } from "lit";
import { navigationGuardFor } from "@waitron/ui";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import type { AlertView } from "../api/servers-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { fill, t } from "../i18n/t.js";
import {
  filingCaseLink,
  openFilingCaseIds,
  renderFilingCaseSentence,
  wholeTimesText,
} from "./alert-format.js";

export type AlertToastNotice = { alerts: AlertView[]; tone: "info" | "error" };

export const alertToastStyles = css`
  wt-toast[data-test="alert-toast"] a {
    color: var(--wt-color-primary-text);
  }
`;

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
  const arrivals = notice?.alerts ?? [];
  const openIds = openFilingCaseIds(alerts);
  const hrefFor = (alert: AlertView) =>
    openIds.has(alert.params.registroId)
      ? filingCaseLink(alert, openIds, canOpen)?.href
      : undefined;
  const [first, second] = arrivals;
  let messageAlert = arrivals.length === 1 ? first : undefined;
  if (arrivals.length === 2 && first && second) {
    const [summary, incident] = first.kind === "ongoing" ? [first, second] : [second, first];
    const href = hrefFor(summary);
    if (
      summary.kind === "ongoing" &&
      incident.kind === "event" &&
      href &&
      href === hrefFor(incident)
    ) {
      messageAlert = incident;
    }
  }
  const message = messageAlert
    ? wholeTimesText(alertMessage(messageAlert.code, messageAlert.params))
    : notice === null
      ? ""
      : fill("alerts.toast_many", { count: String(arrivals.length) });
  const href = messageAlert && hrefFor(messageAlert);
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
        ? html`<span slot="action"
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
