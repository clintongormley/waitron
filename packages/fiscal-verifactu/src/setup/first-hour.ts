import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { InitialSetupActions } from "@waitron/module/src/setup-contract.js";
import { isMinuteIdentity } from "../hour-identity.js";
import type { BoxTimeAction, BoxTimeView } from "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import {
  ClockWait,
  browserOnBox,
  clockProblem,
  clockRowStrings,
  clockWaitValencia,
  middle,
  readClocks,
  record,
  validWait,
  type ClockComparison,
  type ClockWords,
} from "./clock-wait.js";
import {
  emergencyClockWords,
  recoveryHourStrings,
  internetCheckByLocale,
  promotionWords,
} from "./recovery-hour-words.js";
import { fiscalSetupLocale, seriesPurposes, type FiscalSetupLocale } from "./strings.js";

interface Context {
  status: string;
  venue: { timeZone: string };
}
interface Selected {
  status: "selected";
  identity: string;
  input: {
    allocation: {
      installationIdentity: string;
      series: { code: string; purpose: (typeof seriesPurposes)[number] }[];
    };
  };
}
type ClockView = Extract<BoxTimeView, { kind: "ask" }>;
export const firstHourValencia = clockWaitValencia;
function setupWords(locale: FiscalSetupLocale, rangeBlocked: string) {
  const words = clockRowStrings[locale];
  const start = emergencyClockWords[locale];
  return {
    ...words,
    onBox: {
      en: "To continue, keep this screen open and connect this box to the internet.",
      es: "Para continuar, mantén esta pantalla abierta y conecta el servidor a internet.",
      "ca-ES": "Per continuar, mantén aquesta pantalla oberta i connecta el servidor a internet.",
      "ca-ES-valencia":
        "Per a continuar, mantín esta pantalla oberta i connecta el servidor a internet.",
      "gl-ES": "Para continuar, mantén esta pantalla aberta e conecta o servidor a internet.",
    }[locale],
    whySecondClock: internetCheckByLocale[locale],
    rangeBlocked,
    blocked: recoveryHourStrings[locale].blocked,
    later: start.later,
    inUse: start.inUse,
    deviceLater: start.deviceLater,
  };
}

export const firstHourStrings = {
  en: setupWords("en", "The date is outside the range Waitron supports."),
  es: setupWords("es", "La fecha está fuera del intervalo que admite Waitron."),
  "ca-ES": setupWords("ca-ES", "La data queda fora de l’interval que admet Waitron."),
  "ca-ES-valencia": setupWords(
    "ca-ES-valencia",
    "La data queda fora de l’interval que admet Waitron.",
  ),
  "gl-ES": setupWords("gl-ES", "A data está fóra do intervalo que admite Waitron."),
};

@customElement("vf-first-setup-hour")
export class FirstSetupHour extends LitElement {
  @property({ attribute: false }) context!: Context;
  @property({ attribute: false }) api!: InitialSetupActions;
  @property() locale: FiscalSetupLocale = "en";
  @state() private comparison?: ClockComparison;
  @state() private busy = false;
  @state() private sending?: "yes" | "device" | "check-again";
  #wait = new ClockWait<Selected>(this, () => void this.#run(true));
  @state() private testing = false;
  #tested = false;
  #generation = 0;
  #clockInFlight?: ClockView;
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("context") || changed.has("api")) {
      this.#reset();
      this.#tested = false;
      this.comparison = undefined;
      this.#wait.show();
      void this.#run();
    }
  }
  override disconnectedCallback(): void {
    this.#reset();
    super.disconnectedCallback();
  }
  #reset(): void {
    ++this.#generation;
    this.testing = false;
    this.busy = false;
    this.sending = undefined;
    this.#clockInFlight = undefined;
  }
  #begin() {
    const generation = ++this.#generation,
      api = this.api,
      context = this.context;
    const current = () =>
      this.isConnected &&
      generation === this.#generation &&
      api === this.api &&
      context === this.context;
    const send = async (proposal: unknown) => {
      const answer = await api.preparation!(proposal);
      if (!current()) throw new Error("stale setup");
      return answer;
    };
    return { api, context, current, send };
  }
  async #run(automatic = false, press = false): Promise<void> {
    if (
      !this.api?.preparation ||
      !this.api.beforeSelection ||
      this.busy ||
      this.#wait.result?.status === "selected"
    )
      return;
    const { api, context, current, send } = this.#begin();
    this.busy = true;
    // An automatic re-check leaves the current explanation up until its answer replaces it.
    if (!automatic) this.#wait.show();
    let checking = true;
    try {
      const comparison = press ? await this.#wait.confirm(send) : await readClocks(send);
      checking = false;
      this.comparison = comparison;
      const { clock } = comparison;
      if (clock.releaseBlocked || clock.rangeBlocked) {
        const key = clock.rangeBlocked ? "rangeBlocked" : "blocked";
        if (api.selectionFailed)
          return api.selectionFailed(
            { code: "sif.allocation_invalid" },
            (locale) => firstHourStrings[fiscalSetupLocale(locale)][key],
          );
        return this.#wait.show();
      }
      const claimed = context.status === "claimed";
      if (claimed && !clock.secondClock) return this.#wait.waitForSecondClock();
      const select = claimed ? this.#wait.toSelect(comparison) : undefined;
      if (claimed && !select) return;
      if (api.beforeSelection && !this.#tested) {
        this.sending = undefined;
        this.#clockInFlight = undefined;
        this.testing = true;
        try {
          if (!(await api.beforeSelection()) || !current()) return;
        } finally {
          if (current()) this.testing = false;
        }
        this.#tested = true;
        this.busy = false;
        return this.#run(true);
      }
      let result: unknown;
      if (select) result = await api.candidates(select, "browser-owner");
      else result = await api.request();
      if (!current()) return;
      if (!record(result)) throw new Error("invalid selection");
      if (result.status === "waiting") {
        if (!validWait(result)) throw new Error("invalid wait");
      } else if (result.status === "selected") {
        if (
          result.kind !== "waitron-hour-setup" ||
          !isMinuteIdentity(result.identity) ||
          !record(result.input) ||
          !record(result.input.allocation) ||
          result.input.allocation.installationIdentity !== result.identity ||
          !Array.isArray(result.input.allocation.series) ||
          !result.input.allocation.series.every(
            (series) =>
              record(series) &&
              typeof series.code === "string" &&
              series.code !== "" &&
              seriesPurposes.some((purpose) => purpose === series.purpose),
          )
        )
          throw new Error("invalid selection");
        await api.importInput(result.input);
        if (!current()) return;
      } else throw new Error("invalid selection");
      this.#wait.show(undefined, result as unknown as Selected);
    } catch (error) {
      if (!current()) return;
      const problem = clockProblem(error);
      if (api.selectionFailed && (problem?.kind === "later" || problem?.kind === "in-use")) {
        const key = problem.kind === "later" ? "later" : "inUse";
        return api.selectionFailed(
          error,
          (locale) => firstHourStrings[fiscalSetupLocale(locale)][key],
        );
      }
      this.#wait.settle(error, automatic && checking, () => api.selectionFailed?.(error));
    } finally {
      if (current()) {
        this.busy = false;
        this.sending = undefined;
        this.#clockInFlight = undefined;
      }
    }
  }
  /** Sets the box's clock from this device, then compares the clocks again by itself. */
  async #setClock(): Promise<void> {
    if (!this.api?.preparation || this.busy) return;
    const { current, send } = this.#begin();
    this.busy = true;
    this.sending = "device";
    let again = false;
    try {
      again = await this.#wait.setFromDevice(send);
    } catch (error) {
      if (current()) this.#wait.settle(error, false, () => this.api.selectionFailed?.(error));
    } finally {
      if (current()) {
        this.busy = false;
        if (!again) {
          this.sending = undefined;
          this.#clockInFlight = undefined;
        }
      }
    }
    if (again && current()) await this.#run(true);
  }
  #clockView(words: ClockWords): ClockView | undefined {
    const sending = this.sending;
    if (
      this.#clockInFlight &&
      (sending === "yes" || sending === "device" || sending === "check-again")
    )
      return { ...this.#clockInFlight, sending, error: undefined };
    const problem = this.#wait.problem?.kind;
    if (problem !== "confirm" && problem !== "disagreement") return;
    const readings = this.comparison?.clock.usable;
    const box = readings?.find((reading) => reading.source === "box");
    const device = readings?.find((reading) => reading.source === "browser");
    if (!box || (!device && problem === "disagreement")) return;
    return {
      kind: "ask",
      boxAt: middle(box),
      deviceAt: device && middle(device),
      differs: problem === "disagreement",
      correcting: this.#wait.answered,
      checkAgain: true,
      error: this.#wait.deviceError(words),
    };
  }
  #clockAction(event: CustomEvent<{ action: BoxTimeAction }>, view: ClockView): void {
    event.stopPropagation();
    if (this.busy) return;
    const { action } = event.detail;
    switch (action) {
      case "correct":
        this.#wait.showDeviceCorrection();
        break;
      case "device":
        this.#clockInFlight = view;
        void this.#setClock();
        break;
      case "yes":
        this.#clockInFlight = view;
        this.sending = action;
        void this.#run(false, true);
        break;
      case "check-again":
        this.#clockInFlight = view;
        this.sending = action;
        void this.#run();
        break;
    }
  }
  override render() {
    const venue = this.context.venue,
      clock = this.comparison?.clock;
    const t = {
      ...firstHourStrings[this.locale],
      secondClockDo: "",
      secondClockEnds: browserOnBox(clock)
        ? ""
        : promotionWords.emergency[this.locale].secondClockEnds,
    };
    const result = this.#wait.result;
    if (this.testing || result?.status === "selected") return nothing;
    const problem = this.#wait.problem?.kind;
    const clockView = this.#clockView(t);
    const locale = this.locale === "en" ? "en-GB" : this.locale === "es" ? "es-ES" : this.locale;
    if (!clockView && problem !== "second-clock") return nothing;
    return html`<wt-box-time-dialog
      ?required=${!!clockView}
      seconds
      .locale=${locale}
      .timeZone=${venue.timeZone}
      open
      .view=${clockView ?? { kind: "waiting" }}
      @wt-box-time-action=${(event: CustomEvent<{ action: BoxTimeAction }>) => {
        if (clockView) this.#clockAction(event, clockView);
        else if (event.detail.action === "close") this.api.cancelSelection?.();
      }}
    >
      <wt-language-chooser slot="help" .active=${locale} below-only></wt-language-chooser>
      ${problem === "second-clock" ? this.#wait.renderProblem(t, clock, this.locale, venue.timeZone, () => void this.#setClock()) : nothing}
    </wt-box-time-dialog>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "vf-first-setup-hour": FirstSetupHour;
  }
}
