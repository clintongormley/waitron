import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { formMessage, saveFile } from "@waitron/ui";
import { html, type ReactiveControllerHost } from "lit";
import type { DashboardApi } from "../api/client.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";

type Host = ReactiveControllerHost & { readonly api?: DashboardApi };

export interface ReportDownload {
  recordingId: string;
  downloading: boolean;
  refusal: unknown;
}

async function download(host: Host, recorded: ReportDownload): Promise<void> {
  if (divertToPhone("/vat-return")) return;
  if (!host.api || recorded.downloading) return;
  recorded.downloading = true;
  recorded.refusal = null;
  host.requestUpdate();
  try {
    const file = await host.api.downloadWrongVatRates(recorded.recordingId);
    saveFile(file.blob, file.fileName ?? "wrong-vat-rates.xlsx");
  } catch (error) {
    recorded.refusal = error;
  } finally {
    recorded.downloading = false;
    host.requestUpdate();
  }
}

export function reportAction(host: Host, recorded: ReportDownload) {
  const { refusal } = recorded;
  return html`
    ${formMessage(refusal === null ? "" : codeMessage(codeOf(refusal), currentLocale(), paramsOf(refusal)))}
    <wt-button
      data-test="takeaway-vat-download-report"
      variant="secondary"
      size="sm"
      ?loading=${recorded.downloading}
      @click=${(event: Event) => {
        event.stopPropagation();
        void download(host, recorded);
      }}
      >${t("editor.takeaway_vat_download_report")}</wt-button
    >
  `;
}
