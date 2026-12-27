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

async function ready(signal: AbortSignal, api: "setup" | "recovery") {
  const response = await fetch(`/${api}-api/status`, {
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
  });
  const body = response.ok && (await response.json());
  return api === "setup" ? body?.provisioned === false : typeof body?.failures === "number";
}

export async function waitForSetup(
  signal: AbortSignal,
  setupUrl: string,
  onSlow?: () => void,
  recovery = false,
) {
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    if (!signal.aborted) onSlow?.();
  }, 60_000);
  try {
    while (!signal.aborted) {
      if (await ready(signal, "setup").catch(() => false)) {
        if (signal.aborted) return;
        // Only this name maps to loopback. After handover the tab can be on a peer.
        const local = isBoxBrowser() && window.origin === "https://waitron.local";
        window.location.assign(local ? "/box-screen" : setupUrl);
        return;
      }
      if (recovery && slow && (await ready(signal, "recovery").catch(() => false))) {
        if (!signal.aborted) window.location.reload();
        return;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 1000));
    }
  } finally {
    clearTimeout(timer);
  }
}
