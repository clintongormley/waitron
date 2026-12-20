import { html } from "lit";
import type { RESET_BOX } from "@waitron/shared";
import "./wt-input.js";
import "./wt-form-actions.js";
import "./wt-button.js";

// The dialog needs the footer as a direct child for its named slot.
export function resetConfirmation({
  t,
  word,
  busy,
  error,
  change,
  stop,
  reset,
  beforeInput,
  afterInput,
}: {
  t: (key: keyof typeof RESET_BOX.en) => string;
  word: string;
  busy: boolean;
  error: string;
  change: (word: string) => void;
  stop: () => void;
  reset: () => void;
  beforeInput?: unknown;
  afterInput?: unknown;
}) {
  const expected = t("servers.self_reset_word");
  const ready = word === expected && !busy;
  return html`<p>${t("servers.self_reset_loss")}</p>
    <p>${t("servers.self_reset_keeps")}</p>
    ${beforeInput}
    <wt-input
      name="confirmation"
      required
      autocomplete="off"
      autocapitalize="none"
      autocorrect="off"
      label=${t("servers.self_reset_confirm").replace("{word}", expected)}
      .value=${word}
      ?disabled=${busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => change(event.detail.value)}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        if (!busy) stop();
      }}
    ></wt-input>
    ${afterInput}
    <wt-form-actions slot="footer" .error=${error}>
      <wt-button slot="cancel" variant="secondary" autofocus ?disabled=${busy} @click=${stop}
        >${t("servers.handover_stop")}</wt-button
      >
      <wt-button
        variant=${ready || busy ? "danger" : "secondary"}
        ?disabled=${!ready}
        .loading=${busy}
        @click=${reset}
        >${t("servers.self_reset")}</wt-button
      >
    </wt-form-actions>`;
}
