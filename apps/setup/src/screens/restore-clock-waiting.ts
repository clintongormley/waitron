import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { AGREEMENT_MS } from "@waitron/module/src/device-clock.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import {
  EMPTY_REQUIRED,
  submitOnEnter,
  type MasterKeyChangeDetail,
  type WtMasterKeyInput,
} from "@waitron/ui";
import { boxTimeWord } from "@waitron/ui/src/i18n/box-time.js";
import type { BoxTimeAction, BoxTimeView } from "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import { type ApiError, type SetupApi } from "../api/client.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import { currentLocale } from "../i18n/t.js";
import { fieldStyles } from "../form-styles.js";

export interface RestoreClockPage {
  destination: string;
  boxAt: number;
  keyLabel: string;
  keyContinue: string;
  keyRefused: string;
  wrongKey: string;
  setRefused: string;
  clockLines: Record<string, string>;
}

const READ_WAIT_MS = 5000;
// The set request must outlast the host clock setter's 20-second wait.
const SET_WAIT_MS = 25_000;

type Choice = "yes" | "device";
type ClockAnswer = {
  result?: string;
  status?: string;
  reason?: string;
  deviceMs?: number;
  serverMs?: number;
};

@customElement("setup-restore-clock-waiting")
export class SetupRestoreClockWaiting extends LitElement {
  static override styles = fieldStyles;

  @property({ attribute: false }) page!: RestoreClockPage;
  @property({ attribute: false }) api!: SetupApi;
  @state() private view: BoxTimeView = { kind: "loading" };
  @state() private keyChoice?: Choice;
  @state() private keyError = "";
  @state() private keyRequestError = "";
  @state() private attempted = false;
  @state() private enteredKey?: string;
  @state() private sending?: Choice;
  @query("wt-master-key-input") private keyField?: WtMasterKeyInput;
  @query("#continue-restore-clock") private continueButton!: HTMLElement | null;

  #key?: string;
  #generation = 0;
  #poll?: ReturnType<typeof setTimeout>;

  override connectedCallback(): void {
    super.connectedCallback();
    this.view = this.#readings(this.page.boxAt, Date.now());
    window.addEventListener("pagehide", this.#leave);
    this.#poll = setTimeout(this.#look, 5000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.#poll);
    window.removeEventListener("pagehide", this.#leave);
    this.#leave();
  }

  #leave = (): void => {
    this.#generation += 1;
    this.#key = undefined;
    this.attempted = false;
    this.keyChoice = undefined;
    this.enteredKey = undefined;
    this.sending = undefined;
    this.keyField?.clear();
  };

  #readings(
    boxAt: number,
    deviceAt: number,
    differs = Math.abs(boxAt - deviceAt) > AGREEMENT_MS,
  ): Extract<BoxTimeView, { kind: "ask" }> {
    return { kind: "ask", boxAt, deviceAt, differs };
  }

  async #timed(
    route: "compare" | "confirm" | "set",
    key: string,
    generation: number,
  ): Promise<ClockAnswer | undefined> {
    const { id } = await this.api.restoreClock<{ id: string }>(
      "challenge",
      { key },
      AbortSignal.timeout(READ_WAIT_MS),
    );
    if (generation !== this.#generation) return undefined;
    return this.api.restoreClock<ClockAnswer>(
      route,
      { key, challengeId: id, instantMs: Date.now() },
      AbortSignal.timeout(route === "set" ? SET_WAIT_MS : READ_WAIT_MS),
    );
  }

  #clockLine(reason: string): string {
    return Object.hasOwn(this.page.clockLines, reason)
      ? this.page.clockLines[reason]!
      : this.page.setRefused;
  }

  #keyRefusal(error: ApiError, choice: Choice): boolean {
    if (error?.code !== "promotion.break_glass_invalid") return false;
    this.#key = undefined;
    this.enteredKey = undefined;
    this.keyField?.clear();
    const name = refusedKeyName(error);
    this.keyError =
      name === undefined
        ? this.page.keyRefused
        : this.page.wrongKey.replace("{keyName}", () => name);
    this.keyChoice = choice;
    void this.updateComplete.then(async () => {
      await this.keyField?.updateComplete;
      this.keyField?.focus();
    });
    return true;
  }

  async #send(choice: Choice, key: string): Promise<void> {
    if (this.sending !== undefined || this.view.kind !== "ask") return;
    const shown = this.view;
    this.sending = choice;
    const generation = ++this.#generation;
    this.keyError = "";
    this.keyRequestError = "";
    this.view = { ...shown, error: undefined };
    try {
      let answer = await this.#timed(choice === "yes" ? "confirm" : "set", key, generation);
      if (answer?.status === "set" && generation === this.#generation) {
        answer = await this.#timed("confirm", key, generation);
      }
      if (generation !== this.#generation) return;
      this.#key = key;
      this.enteredKey = undefined;
      this.attempted = false;
      this.keyChoice = undefined;
      if (answer?.result === "confirmed") {
        this.view = { kind: "done", text: boxTimeWord(currentLocale(), "box_time.confirmed") };
      } else {
        const reason = answer?.reason ?? answer?.result ?? "unknown";
        if (reason === "same_machine") {
          this.view = { kind: "refused", text: this.#clockLine(reason) };
        } else {
          this.view = { ...shown, error: this.#clockLine(reason) };
          void this.#checkAgain(this.#clockLine(reason));
        }
      }
    } catch (error) {
      if (generation !== this.#generation || this.#keyRefusal(error as ApiError, choice)) return;
      if (this.keyChoice !== undefined) this.keyRequestError = this.page.setRefused;
      else this.view = { ...shown, error: this.page.setRefused };
    } finally {
      if (this.sending === choice) this.sending = undefined;
    }
  }

  async #checkAgain(actionError?: string): Promise<void> {
    const generation = ++this.#generation;
    const key = this.#key;
    try {
      if (key === undefined) {
        const response = await fetch(location.href, {
          cache: "no-store",
          headers: { accept: "text/html" },
          signal: AbortSignal.timeout(READ_WAIT_MS),
        });
        const html = new DOMParser().parseFromString(await response.text(), "text/html");
        const config =
          html.querySelector<HTMLElement>("#restore-clock-waiting")?.dataset.restoreClock;
        if (generation !== this.#generation) return;
        if (config === undefined) throw new Error("Clock reading unavailable");
        this.view = this.#readings((JSON.parse(config) as RestoreClockPage).boxAt, Date.now());
        return;
      }
      const answer = await this.#timed("compare", key, generation);
      if (generation !== this.#generation || answer === undefined) return;
      if (typeof answer.serverMs !== "number" || typeof answer.deviceMs !== "number") {
        this.view = {
          kind: "refused",
          text: actionError ?? this.#clockLine(answer.result ?? "challenge"),
          checkAgain: answer.result !== "same_machine",
        };
      } else {
        this.view = {
          ...this.#readings(answer.serverMs, answer.deviceMs, answer.result === "differs"),
          error: actionError,
        };
      }
    } catch (error) {
      if (generation !== this.#generation) return;
      if ((error as ApiError | undefined)?.code === "promotion.break_glass_invalid") {
        this.#key = undefined;
        this.view = { kind: "refused", text: this.page.keyRefused, checkAgain: true };
        return;
      }
      if (
        this.view.kind === "ask" &&
        error instanceof DOMException &&
        error.name === "TimeoutError"
      ) {
        this.view = { ...this.view, error: this.page.setRefused };
      } else {
        this.view = {
          kind: "refused",
          text: actionError ?? this.page.setRefused,
          checkAgain: true,
        };
      }
    }
  }

  #look = async (): Promise<void> => {
    const confirmed = this.view.kind === "done";
    const generation = this.#generation;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), READ_WAIT_MS);
    try {
      const response = await fetch(this.page.destination, {
        cache: "no-store",
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      const answer = await response.json().catch(() => undefined);
      if (!this.isConnected) return;
      if (answer?.error?.code !== "server.waiting_for_clock") {
        this.#leave();
        location.replace(this.page.destination);
        return;
      }
      if (
        confirmed &&
        generation === this.#generation &&
        answer.error.params?.confirmed === false
      ) {
        this.view = { kind: "loading" };
        void this.#checkAgain();
      }
    } catch {
      // A missed look across a restart will be retried.
    } finally {
      clearTimeout(deadline);
    }
    if (this.isConnected) this.#poll = setTimeout(this.#look, 5000);
  };

  #action(event: CustomEvent<{ action: BoxTimeAction }>): void {
    event.stopPropagation();
    if (this.sending !== undefined || this.keyChoice !== undefined) return;
    const { action } = event.detail;
    if (action === "check-again") void this.#checkAgain();
    else if (this.view.kind === "ask") {
      if (action === "correct") {
        this.view = { ...this.view, correcting: true, checkAgain: true, error: undefined };
      } else if (action === "yes" || action === "device") {
        if (this.#key !== undefined) void this.#send(action, this.#key);
        else this.keyChoice = action;
      }
    }
  }

  #cancelKey(): void {
    if (this.sending !== undefined) return;
    this.attempted = false;
    this.keyChoice = undefined;
    this.enteredKey = undefined;
    this.keyError = "";
    this.keyRequestError = "";
  }

  #submit(event: Event): void {
    event.preventDefault();
    if (this.keyChoice === undefined || this.sending !== undefined) return;
    if (this.enteredKey === undefined) {
      this.attempted = true;
      this.keyField?.focus();
    } else {
      void this.#send(this.keyChoice, this.enteredKey);
    }
  }

  override render(): TemplateResult {
    const view =
      this.view.kind === "ask" && this.keyChoice === undefined
        ? { ...this.view, sending: this.sending }
        : this.view;
    return html`<wt-box-time-dialog
        required
        seconds
        .open=${this.keyChoice === undefined}
        .locale=${currentLocale()}
        .view=${view}
        @wt-box-time-action=${this.#action}
        ><slot slot="help"></slot
      ></wt-box-time-dialog>
      ${
        this.keyChoice === undefined
          ? nothing
          : html` <wt-dialog
              open
              form-width
              .heading=${this.page.keyLabel}
              .dismissible=${this.sending === undefined}
              @wt-close=${this.#cancelKey}
            >
              <form
                @submit=${this.#submit}
                @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.continueButton)}
              >
                <wt-master-key-input
                  class="field"
                  required
                  .copy=${masterKeyFieldWords()}
                  .readPack=${loadRecoveryPackReader}
                  .maxPdfBytes=${MAX_PACK_PDF}
                  .disabled=${this.sending !== undefined}
                  .attempted=${this.attempted}
                  .error=${this.keyError || (this.attempted && !this.enteredKey ? EMPTY_REQUIRED : "")}
                  @wt-change=${(event: CustomEvent<MasterKeyChangeDetail>) => {
                    event.stopPropagation();
                    this.enteredKey = event.detail.masterKey ?? undefined;
                    this.keyError = "";
                  }}
                ></wt-master-key-input>
                <wt-form-actions .error=${this.keyRequestError}>
                  <wt-button
                    slot="cancel"
                    variant="secondary"
                    .disabled=${this.sending !== undefined}
                    @click=${this.#cancelKey}
                    >${boxTimeWord(currentLocale(), "box_time.close")}</wt-button
                  >
                  <wt-button
                    id="continue-restore-clock"
                    variant="primary"
                    .disabled=${this.sending !== undefined || (this.attempted && this.enteredKey === undefined)}
                    .loading=${this.sending !== undefined}
                    @click=${this.#submit}
                    >${this.page.keyContinue}</wt-button
                  >
                </wt-form-actions>
              </form>
            </wt-dialog>`
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-restore-clock-waiting": SetupRestoreClockWaiting;
  }
}
