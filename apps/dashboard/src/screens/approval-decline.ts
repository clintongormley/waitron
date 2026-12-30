import { TIME_RANGE_SEPARATOR } from "@waitron/shared";
import { html, nothing, type ReactiveControllerHost } from "lit";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { t } from "../i18n/t.js";

export function declineTime(date: string, times: string) {
  return (
    date.replaceAll(" ", "\u00a0") +
    " · " +
    times
      .replaceAll(TIME_RANGE_SEPARATOR, "\u2060" + TIME_RANGE_SEPARATOR + "\u2060")
      .replaceAll(" (", "\u00a0(")
  );
}

export class ApprovalDecline {
  #request?: { heading: string; description: string; send: () => void };

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  hostDisconnected() {
    this.#request = undefined;
  }

  ask(heading: string, description: string, send: () => void) {
    this.#request = { heading, description, send };
    this.host.requestUpdate();
  }

  render() {
    const request = this.#request;
    if (!request) return nothing;
    const close = () => {
      this.#request = undefined;
      this.host.requestUpdate();
    };
    return html`<wt-modal
      size="compact"
      open
      heading=${request.heading}
      description=${request.description}
      description-subtitle
      @wt-close=${close}
    >
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          data-cancel-decline
          variant="secondary"
          @click=${(event: Event) => void (event.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-confirm-decline
          variant="danger"
          @click=${async (event: Event) => {
            const modal = (event.currentTarget as HTMLElement).closest("wt-modal")!;
            if (this.#request === request && (await modal.requestClose("cancel"))) request.send();
          }}
          >${t("approvals.confirm_decline")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
