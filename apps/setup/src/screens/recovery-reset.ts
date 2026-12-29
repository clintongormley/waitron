import { LitElement, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { BOX_CANNOT_START, isSupportedLocale, RESET_BOX, RECOVERY_RESET } from "@waitron/shared";
import {
  resetConfirmation,
  waitForSetup,
} from "@waitron/ui/src/components/wt-reset-confirmation.js";
import { t } from "../i18n/t.js";

@customElement("setup-recovery-reset")
export class RecoveryReset extends LitElement {
  // Inherit the page’s paragraph styles.
  protected override createRenderRoot() {
    return this;
  }
  /** The page that Stop and Enter open. */
  @property() back = "/";
  @state() private word = "";
  @state() private busy = false;
  @state() private error = "";
  @state() private restart?: "wait" | "timeout";
  private lifetime = new AbortController();

  override disconnectedCallback() {
    this.lifetime.abort();
    super.disconnectedCallback();
  }

  protected override firstUpdated() {
    void this.updateComplete.then(() => this.renderRoot.querySelector("wt-button")?.focus());
  }

  private get language() {
    if (this.lang === "eu-ES") return "eu";
    if (this.lang === "gl-ES") return "gl";
    if (this.lang === "ca-ES-valencia") return "va";
    if (this.lang === "ca-ES") return "ca";
    return this.lang === "es-ES" ? "es" : "en";
  }

  private get restartWords() {
    return BOX_CANNOT_START[isSupportedLocale(this.lang) ? this.lang : "en-GB"];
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
        const heading = this.closest("main")?.querySelector("h1");
        if (heading) {
          heading.textContent = document.title = this.restartWords.restartTitle;
          heading.tabIndex = -1;
          heading.focus();
        }
        const obsolete = ".report, .controls > a, .box-languages";
        this.closest("main")
          ?.querySelectorAll(obsolete)
          .forEach((item) => item.remove());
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
    if (this.restart)
      return html`<p class="line" role="status">
        <span class="spinner"></span
        >${this.restart === "timeout" ? this.restartWords.restartSlow : ""}
      </p>`;
    return resetConfirmation({
      boxPage: true,
      t: (key) => words[key],
      word: this.word,
      busy: this.busy,
      error: this.error,
      change: (word) => {
        this.word = word;
        this.error = "";
      },
      stop: () => window.location.assign(this.back),
      reset: () => void this.reset(),
    });
  }
}
