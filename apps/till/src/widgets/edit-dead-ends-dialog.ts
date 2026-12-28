import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { WtDialog } from "@waitron/ui";
import type { EditDeadEnds } from "../state/till-app-types.js";
import { t } from "../i18n/t.js";
import { trackDialog } from "./track-dialog.js";

export interface EditDeadEndsHandlers {
  current: () => boolean;
  beforeClose: WtDialog["beforeClose"] | undefined;
  closed: () => void;
  pickStation: (stationId: string | undefined) => void;
  retry: () => void;
}

export function renderEditDeadEnds(
  pending: EditDeadEnds,
  handlers: EditDeadEndsHandlers,
): TemplateResult | typeof nothing {
  const { current } = handlers;
  const unanswered = pending.attempted === true && pending.stationId === undefined;
  return html`${keyed(
    pending.change,
    html`<wt-dialog
      ${trackDialog()}
      data-edit-dead-ends
      .open=${true}
      .heading=${t("table.preview_title")}
      .beforeClose=${handlers.beforeClose}
      @wt-close=${(event: Event) => {
        if (event.target !== event.currentTarget || !current()) return;
        handlers.closed();
      }}
    >
      <till-dead-ends-section
        .attempted=${pending.attempted === true}
        .answer=${pending.answer}
        .choices=${new Map(pending.stationId === undefined ? [] : [["0", pending.stationId]])}
        .allowRemove=${false}
        @make-at=${(event: CustomEvent<{ key: string; stationId: string }>) => {
          if (!current() || !(event.currentTarget as HTMLElement).isConnected) return;
          handlers.pickStation(event.detail.stationId || undefined);
        }}
      ></till-dead-ends-section>
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          data-edit-dead-ends-cancel
          @click=${(event: Event) => {
            if (!current() || !(event.currentTarget as HTMLElement).isConnected) return;
            void (event.currentTarget as HTMLElement)
              .closest<WtDialog>("wt-dialog")!
              .requestClose("cancel");
          }}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${unanswered ? "secondary" : "primary"}
          data-edit-dead-ends-retry
          ?disabled=${unanswered}
          @click=${(event: Event) => {
            if ((event.currentTarget as HTMLElement).isConnected) handlers.retry();
          }}
          >${t("table.preview_confirm")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`,
  )}`;
}
