import { draftScopeFor, type DraftScope, type LeaveReason } from "@waitron/ui";
import { TIME_RANGE_SEPARATOR } from "@waitron/shared";
import { html, nothing, type ReactiveControllerHost } from "lit";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-textarea.js";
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
  #request?: {
    modal?: HTMLElementTagNameMap["wt-modal"];
    error: string;
    change: (text: string) => void;
    scope: DraftScope<string>;
    beforeClose: (reason: LeaveReason) => Promise<boolean>;
    id: string;
    heading: string;
    description: string;
    label: string;
    send: (reason?: string) => Promise<void> | void;
  };

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {
    host.addController(this);
  }

  hostDisconnected() {
    this.#request?.scope.dispose();
    this.#request = undefined;
  }

  ask(
    id: string,
    heading: string,
    description: string,
    label: string,
    send: (reason?: string) => Promise<void> | void,
  ) {
    let value = "";
    const { coordinator, scope } = draftScopeFor<string>(this.host, {
      id: {},
      current: () => value.trim(),
      snapshot: (text) => text,
      equal: (a, b) => a === b,
      restore: (text) => {
        value = text;
      },
    });
    scope.commit("");
    const beforeClose = async (reason: LeaveReason) =>
      !coordinator ||
      (await coordinator.request({ scopes: [scope.id], reason, proceed() {} })) === "proceeded";
    this.#request = {
      error: "",
      id,
      heading,
      description,
      label,
      send,
      scope,
      beforeClose,
      change: (text) => {
        value = text;
        scope.changed();
      },
    };
    this.host.requestUpdate();
  }

  resolved() {
    if (this.#request?.modal) this.#request.modal.open = false;
  }

  refuse(message: string) {
    if (!this.#request?.modal) return false;
    this.#request.error = message;
    return true;
  }

  render() {
    const request = this.#request;
    if (!request) return nothing;
    const close = () => {
      request.scope.dispose();
      this.#request = undefined;
      this.host.requestUpdate();
    };
    return html`<wt-modal
      data-decline-for=${request.id}
      size="compact"
      open
      heading=${request.heading}
      description=${request.description}
      description-subtitle
      .dismissible=${!request.modal}
      .beforeClose=${request.beforeClose}
      @wt-close=${close}
    >
      <wt-textarea
        name="declineReason"
        .disabled=${!!request.modal}
        @wt-change=${(event: CustomEvent<{ value: string }>) => request.change(event.detail.value)}
        .label=${request.label}
        maxlength="500"
      ></wt-textarea>
      <wt-form-actions slot="footer" .error=${request.error}>
        <wt-button
          slot="cancel"
          data-cancel-decline
          .disabled=${!!request.modal}
          variant="secondary"
          @click=${(event: Event) => void (event.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-confirm-decline
          .loading=${!!request.modal}
          variant="danger"
          @click=${async (event: Event) => {
            const modal = (event.currentTarget as HTMLElement).closest("wt-modal")!;
            const reason = modal.querySelector("wt-textarea")!.value.trim();
            if (this.#request !== request || request.modal) return;
            request.modal = modal;
            request.error = "";
            this.host.requestUpdate();
            try {
              await request.send(reason || undefined);
              if (this.#request === request && !request.error) modal.open = false;
            } finally {
              request.modal = undefined;
              this.host.requestUpdate();
            }
          }}
          >${t("approvals.confirm_decline")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
