import { isBoxBrowser } from "../box-browser.js";
import { html, nothing } from "lit";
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
  boxPage = false,
  beforeInput,
}: {
  t: (key: keyof typeof RESET_BOX.en) => string;
  word: string;
  busy: boolean;
  error: string;
  change: (word: string) => void;
  stop: () => void;
  reset: () => void;
  boxPage?: boolean;
  beforeInput?: unknown;
}) {
  const expected = t("servers.self_reset_word");
  const label = t("servers.self_reset_confirm").replace("{word}", expected);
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
      label=${label}
      ?label-above=${boxPage}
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
    <wt-form-actions slot="footer" .error=${error}>
      <wt-button slot="cancel" variant="secondary" autofocus ?disabled=${busy} @click=${stop}
        >${t("servers.handover_stop")}</wt-button
      >
      <wt-button
        slot=${boxPage ? "cancel" : nothing}
        variant=${ready || busy ? "danger" : "secondary"}
        ?disabled=${!ready}
        .loading=${busy}
        @click=${reset}
        >${t("servers.self_reset")}</wt-button
      >
    </wt-form-actions>`;
}

// Only this name is mapped to loopback by the launcher. After handover the tab can be on a peer.
export function resetDestination(setupUrl: string, origin: string): string {
  return isBoxBrowser() && origin === "https://waitron.local" ? "/box-screen" : setupUrl;
}

async function setupIsReady(signal: AbortSignal): Promise<boolean> {
  const response = await fetch("/setup-api/status", {
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
  });
  return response.ok && (await response.json())?.provisioned === false;
}

export async function waitForSetup(signal: AbortSignal, setupUrl: string, onSlow?: () => void) {
  const timer = setTimeout(() => {
    if (!signal.aborted) onSlow?.();
  }, 60_000);
  try {
    while (!signal.aborted) {
      if (await setupIsReady(signal).catch(() => false)) {
        if (!signal.aborted) window.location.assign(setupUrl);
        return;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 1000));
    }
  } finally {
    clearTimeout(timer);
  }
}
