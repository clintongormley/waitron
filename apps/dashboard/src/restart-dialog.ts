import { html, nothing, type TemplateResult } from "lit";
import { t } from "./i18n/t.js";

export function restartDialog({
  open,
  busy,
  error,
  stop,
  confirm,
  endSafeMode,
}: {
  open: boolean;
  busy: boolean;
  error: string;
  stop: () => void;
  confirm: () => void;
  endSafeMode?: boolean;
}): TemplateResult {
  return html`<wt-dialog
    data-test="box-restart-dialog"
    .open=${open}
    .dismissible=${!busy}
    heading=${t(endSafeMode ? "mode.safe.question" : "box_status.restart.question")}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      stop();
    }}
  >
    <p data-test="box-restart-what">${t("box_status.restart.what")}</p>
    ${endSafeMode ? html`<p>${t("mode.safe.again")}</p>` : nothing}
    <wt-form-actions slot="footer" .error=${error}>
      <wt-button
        slot="cancel"
        variant="secondary"
        data-test="box-restart-stop"
        ?disabled=${busy}
        @click=${stop}
        >${t("box_status.restart.stop")}</wt-button
      >
      <wt-button
        variant="primary"
        data-test="box-restart-confirm"
        ?disabled=${busy}
        ?loading=${busy}
        @click=${confirm}
        >${t(endSafeMode ? "mode.safe.end" : "box_status.restart.confirm")}</wt-button
      >
    </wt-form-actions>
  </wt-dialog>`;
}
