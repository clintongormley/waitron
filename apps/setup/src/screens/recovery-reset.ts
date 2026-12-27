import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { RESET_BOX, RECOVERY_RESET } from "@waitron/shared";
import {
  resetConfirmation,
  waitForSetup,
} from "@waitron/ui/src/components/wt-reset-confirmation.js";
import { t } from "../i18n/t.js";

@customElement("setup-recovery-reset")
export class RecoveryReset extends LitElement {
  // Inherit the recovery card’s heading and paragraph styles.
  protected override createRenderRoot() {
    return this;
  }
  @state() private word: string | null = null;
  @state() private busy = false;
  @state() private error = "";
  @state() private restart?: "wait" | "timeout";
  private lifetime = new AbortController();

  override disconnectedCallback() {
    this.lifetime.abort();
    super.disconnectedCallback();
  }

  private show(word: string | null) {
    this.word = word;
    this.error = "";
    void this.updateComplete.then(() => this.renderRoot.querySelector("wt-button")?.focus());
  }

  private get language() {
    if (this.lang === "eu-ES") return "eu";
    if (this.lang === "gl-ES") return "gl";
    if (this.lang === "ca-ES-valencia") return "va";
    if (this.lang === "ca-ES") return "ca";
    return this.lang === "es-ES" ? "es" : "en";
  }

  private async reset() {
    const lang = this.language;
    const words = RESET_BOX[lang];
    if (this.busy || this.word !== words["servers.self_reset_word"]) return;
    this.busy = true;
    this.error = "";
    const unknown = t("shell.connection.server_problem", this.lang);
    try {
      const response = await fetch("/recovery-api/reset", {
        method: "POST",
        body: new URLSearchParams({ confirmation: "reset" }),
      });
      const answer = await response.json();
      if (response.status === 202 && answer.ok === true) {
        this.restart = "wait";
        for (const button of document.querySelectorAll("button")) button.disabled = true;
        for (const item of document.querySelectorAll<HTMLElement>("form, a")) item.inert = true;
        const slow = () => {
          this.restart = "timeout";
        };
        await waitForSetup(this.lifetime.signal, "/", slow, true);
        return;
      }
      const reasons: Record<string, string> = {
        ...RECOVERY_RESET[lang],
        environment: words["servers.self_reset_environment"],
        origin: words["servers.self_reset_local"],
        joined_another_box: words["servers.self_reset_joined"],
        remove_other_boxes: words["servers.self_reset_other_boxes"],
        confirmation: words["servers.self_reset_confirm"].replace(
          "{word}",
          words["servers.self_reset_word"],
        ),
      };
      this.error = Object.hasOwn(reasons, answer.reason) ? reasons[answer.reason]! : unknown;
    } catch {
      this.error = unknown;
    } finally {
      this.busy = false;
    }
  }

  override render() {
    const words = RESET_BOX[this.language];
    const title = words["servers.self_reset"];
    if (this.restart === "wait")
      return html`<p role="status">${words["servers.self_reset_wait"]}</p>`;
    if (this.restart === "timeout")
      return html`<p role="status">${words["servers.self_reset_timeout"]}</p>`;
    if (this.word === null)
      return html`<wt-button variant="danger" @click=${() => this.show("")}>${title}</wt-button>`;
    return html`<h2>${title}</h2>
      ${resetConfirmation({
        boxPage: true,
        t: (key) => words[key],
        word: this.word,
        busy: this.busy,
        error: this.error,
        change: (word) => {
          this.word = word;
          this.error = "";
        },
        stop: () => this.show(null),
        reset: () => void this.reset(),
      })}`;
  }
}
