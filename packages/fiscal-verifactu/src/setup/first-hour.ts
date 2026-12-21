import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatZoneName } from "@waitron/shared";
import { countryNameFor } from "@waitron/country-packs";
import { baseStyles, draftScopeFor, type DraftScope } from "@waitron/ui";
import type { InitialSetupActions } from "@waitron/module/src/setup-contract.js";
import { isMinuteIdentity } from "../hour-identity.js";
import type { BoxTimeAction, BoxTimeView } from "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import {
  ClockWait,
  clockProblem,
  clockWaitCa,
  clockWaitGl,
  clockWaitStrings,
  clockWaitValencia,
  middle,
  readClocks,
  record,
  validWait,
  type ClockComparison,
} from "./clock-wait.js";
import {
  checkVenueCa,
  checkVenueGl,
  checkVenueStrings,
  checkVenueStyles,
  checkVenueValencia,
  detailRow,
} from "./check-venue.js";
import { emergencyClockWords } from "./recovery-hour-words.js";
import { seriesPurposes, type FiscalSetupLocale } from "./strings.js";

interface Draft {
  reviewed: boolean;
}
interface Context {
  status: string;
  environment: "production" | "preproduction";
  venue: {
    legalName: string;
    country: string;
    taxId: string;
    name: string;
    city: string;
    fiscalTerritory: string;
    timeZone: string;
  };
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
const empty = (): Draft => ({ reviewed: false });
function venueWords<T extends { chosen: string }>({ chosen: seriesHeading, ...words }: T) {
  void seriesHeading;
  return words;
}
const shippedFirstHourStrings = {
  en: {
    ...clockWaitStrings.en,
    ...venueWords(checkVenueStrings.en),
    rangeBlocked: "The date is outside the range Waitron supports.",
    place: "Place",
    confirmWhyProceedServer:
      "The box could not check its time over the internet. Check that the box's time below is right before you press Proceed.",
    secondClockDo:
      "Let the box keep its time over the internet, or open this page on a phone or till on the venue's network and enter the setup password.",
    secondClockEnds:
      "It carries on by itself once the box keeps its time over the internet, or on the phone if you carry on there.",
  },
  es: {
    ...clockWaitStrings.es,
    ...venueWords(checkVenueStrings.es),
    rangeBlocked: "La fecha está fuera del intervalo que admite Waitron.",
    place: "Lugar",
    confirmWhyProceedServer:
      "El servidor no ha podido comprobar su hora por internet. Comprueba que la hora del servidor que aparece abajo es correcta antes de pulsar Continuar.",
    secondClockDo:
      "Deja que el servidor se ponga en hora por internet, o abre esta página desde un móvil o una caja del local y escribe la contraseña de la configuración.",
    secondClockEnds:
      "Sigue sola cuando el servidor se ponga en hora por internet, o en el móvil si sigues allí.",
  },
};

export const firstHourCa: Record<keyof typeof shippedFirstHourStrings.en, string> = {
  ...clockWaitCa,
  ...venueWords(checkVenueCa),
  rangeBlocked: "La data queda fora de l’interval que admet Waitron.",
  place: "Local",
  confirmWhyProceedServer:
    "El servidor no ha pogut comprovar l’hora per internet. Comprova que l’hora del servidor que es mostra és correcta abans de prémer Continua.",
  secondClockDo:
    "Deixa que el servidor ajusti el rellotge per internet, o obre aquesta pàgina en un mòbil o una caixa de la xarxa del local i introdueix la contrasenya de configuració.",
  secondClockEnds:
    "La configuració continuarà automàticament quan el servidor ajusti el rellotge per internet, o al mòbil si continues des d’allà.",
};

export const firstHourValencia = {
  ...clockWaitValencia,
  ...venueWords(checkVenueValencia),
  rangeBlocked: "La data queda fora de l’interval que admet Waitron.",
  secondClockDo:
    "Deixa que el servidor ajuste el rellotge per internet, o obri esta pàgina en un mòbil o una caixa de la xarxa del local i introduïx la contrasenya de configuració.",
  secondClockEnds:
    "La configuració continuarà automàticament quan el servidor ajuste el rellotge per internet, o al mòbil si continues des d’allí.",
} satisfies Partial<typeof firstHourCa>;

const translations = {
  ...shippedFirstHourStrings,
  "gl-ES": {
    ...clockWaitGl,
    ...venueWords(checkVenueGl),
    rangeBlocked: "A data está fóra do intervalo que admite Waitron.",
    place: "Local",
    confirmWhyProceedServer:
      "O servidor non puido comprobar a hora por internet. Comproba que a hora do servidor que se amosa é correcta antes de premer Continúa.",
    secondClockDo:
      "Deixa que o servidor axuste o reloxo por internet ou abre esta páxina nun móbil ou nun punto de venda da rede do local e introduce o contrasinal de configuración.",
    secondClockEnds:
      "A configuración continuará automaticamente cando o servidor axuste o reloxo por internet ou no móbil se continúas desde alí.",
  },
  "ca-ES": firstHourCa,
  "ca-ES-valencia": { ...firstHourCa, ...firstHourValencia },
};

function setupWords(locale: FiscalSetupLocale) {
  const words = translations[locale];
  const start = emergencyClockWords[locale];
  return {
    ...words,
    whyWait: start.whyWait,
    whySecondClock: start.whySecondClock,
    minuteTaken: start.minuteTaken,
    newCodeIn: words.continuesIn,
    later: start.later,
    inUse: start.inUse,
    deviceLater: start.deviceLater,
    laterAfterSet: start.laterAfterSet,
  };
}

export const firstHourStrings = {
  en: setupWords("en"),
  es: setupWords("es"),
  "ca-ES": setupWords("ca-ES"),
  "ca-ES-valencia": setupWords("ca-ES-valencia"),
  "gl-ES": setupWords("gl-ES"),
};

@customElement("vf-first-setup-hour")
export class FirstSetupHour extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        overflow-wrap: anywhere;
      }
      h2 {
        font-size: var(--wt-font-size-lg);
      }
      label {
        display: flex;
        align-items: baseline;
        gap: var(--wt-space-2);
        padding-block: var(--wt-space-2);
        min-height: var(--wt-tap-min);
        box-sizing: border-box;
      }
      input {
        accent-color: var(--wt-color-primary);
        flex-shrink: 0;
      }
    `,
    checkVenueStyles,
  ];
  @property({ attribute: false }) context!: Context;
  @property({ attribute: false }) api!: InitialSetupActions;
  @property() locale: FiscalSetupLocale = "en";
  @state() private draft = empty();
  @state() private comparison?: ClockComparison;
  @state() private busy = false;
  /** The button whose own request is being sent, which stays on screen while it is. */
  @state() private sending?:
    "proceed" | "compareAgain" | "tryAgain" | "yes" | "device" | "check-again";
  @state() private error = false;
  #wait = new ClockWait<Selected>(this, () => void this.#run(true));
  #tested = false;
  #confirmed = false;
  /** The box had recorded a wait before this page asked it for one or any field changed. */
  #recordedWait = false;
  /**
   * Since it loaded, the page asked the box for the series, a field changed, or it was taken off the
   * screen.
   */
  #askedOrEdited = false;
  #generation = 0;
  #scope?: DraftScope<Draft>;
  #clockInFlight?: ClockView;
  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (this.isConnected && !this.api?.beforeSelection && !this.#scope) {
      this.#scope = draftScopeFor(this, {
        id: this,
        parent:
          this.getRootNode() instanceof ShadowRoot
            ? (this.getRootNode() as ShadowRoot).host
            : undefined,
        current: () => this.draft,
        snapshot: (v) => ({ ...v }),
        equal: (a, b) => a.reviewed === b.reviewed,
        restore: () => this.#clear(),
      }).scope;
      this.#scope.commit(empty());
    }
    if (changed.has("context") || changed.has("api")) {
      this.#clear();
      this.#tested = false;
      if (this.api?.beforeSelection) {
        this.#confirmed = true;
      }
      void this.#run();
    }
  }
  override disconnectedCallback(): void {
    ++this.#generation;
    this.busy = false;
    this.sending = undefined;
    this.#clockInFlight = undefined;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#confirmed = false;
    this.#recordedWait = false;
    this.#askedOrEdited = true;
    super.disconnectedCallback();
  }
  #clear(): void {
    ++this.#generation;
    this.busy = false;
    this.sending = undefined;
    this.#clockInFlight = undefined;
    this.draft = empty();
    this.comparison = undefined;
    this.#confirmed = false;
    this.#recordedWait = false;
    this.#askedOrEdited = false;
    this.#wait.show();
    this.error = false;
    this.#changed();
  }
  #changed(): void {
    this.#scope?.changed();
    this.dispatchEvent(new CustomEvent("initial-setup-changed", { bubbles: true, composed: true }));
  }
  /**
   * Stops a page that was carrying on to the series. Before that, what the clocks showed stays up,
   * and a wait for a second clock keeps checking.
   */
  #edit(change: Partial<Draft>): void {
    const carrying = this.#confirmed || this.#recordedWait;
    ++this.#generation;
    this.busy = false;
    this.sending = undefined;
    this.#clockInFlight = undefined;
    this.draft = { ...this.draft, ...change };
    this.#confirmed = false;
    this.#recordedWait = false;
    this.#askedOrEdited = true;
    if (carrying) this.#wait.show();
    this.error = false;
    this.#changed();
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
  /** `press`: Proceed pressed while the step showing both times was on screen, which confirms them. */
  async #run(automatic = false, press = false): Promise<void> {
    if (!this.api?.preparation || this.busy || this.#wait.result?.status === "selected") return;
    const { api, context, current, send } = this.#begin();
    const recorded = this.#recordedWait;
    this.busy = true;
    this.error = false;
    // An automatic re-check leaves the current explanation up until its answer replaces it.
    if (!automatic) this.#wait.show();
    try {
      const comparison = press ? await this.#wait.confirm(send) : await readClocks(send);
      this.comparison = comparison;
      const { clock } = comparison;
      if (clock.releaseBlocked || clock.rangeBlocked) {
        if (api.selectionFailed) return api.selectionFailed({ code: "sif.allocation_invalid" });
        return this.#wait.show();
      }
      const claimed = context.status === "claimed";
      if (claimed && !clock.secondClock) return this.#wait.waitForSecondClock();
      if (!this.#confirmed && !recorded) {
        this.#wait.show();
        if (!claimed || clock.disagreement) return;
        // Only for what it shows: the times to confirm when no internet time is among the clocks.
        this.#wait.toSelect(comparison);
        this.#wait.showPreview(await send({ action: "selection" }));
        this.#recordedWait = !this.#askedOrEdited && this.#wait.counting;
        return;
      }
      const select = claimed ? this.#wait.toSelect(comparison) : undefined;
      if (claimed && !select) return;
      if (api.beforeSelection && !this.#tested) {
        this.sending = undefined;
        this.#clockInFlight = undefined;
        if (!(await api.beforeSelection()) || !current()) return;
        this.#tested = true;
        this.busy = false;
        return this.#run(true);
      }
      let result: unknown;
      this.#askedOrEdited = true;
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
      if (
        api.selectionFailed &&
        (!problem || problem.kind === "later" || problem.kind === "in-use")
      )
        return api.selectionFailed(error);
      if (!this.#confirmed && !recorded && problem?.kind === "disagreement") {
        this.#wait.show();
      } else {
        this.#wait.settle(error, automatic, () => {
          this.error = true;
        });
      }
    } finally {
      if (current()) {
        this.busy = false;
        this.sending = undefined;
        this.#clockInFlight = undefined;
        if (!this.#wait.waiting) this.#recordedWait = false;
      }
    }
  }
  /** Sets the box's clock from this device, then compares the clocks again by itself. */
  async #setClock(): Promise<void> {
    if (!this.api?.preparation || this.busy) return;
    const { current, send } = this.#begin();
    this.busy = true;
    this.sending = "device";
    this.error = false;
    let again = false;
    try {
      again = await this.#wait.setFromDevice(send);
    } catch (error) {
      if (current())
        this.#wait.settle(error, false, () => {
          if (this.api.selectionFailed) return this.api.selectionFailed(error);
          this.error = true;
        });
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
  #clockView(words: (typeof firstHourStrings)[FiscalSetupLocale]): ClockView | undefined {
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
    if (!box || !device) return;
    return {
      kind: "ask",
      boxAt: middle(box),
      deviceAt: middle(device),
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
        if (!this.api.beforeSelection && !this.draft.reviewed) return;
        this.#confirmed = true;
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
    const t = firstHourStrings[this.locale];
    const venue = this.context.venue,
      clock = this.comparison?.clock;
    const result = this.#wait.result;
    if (result?.status === "selected") return nothing;
    const locked = this.busy;
    const carrying = this.#confirmed || this.#recordedWait;
    const problem = this.#wait.problem?.kind;
    const sending = this.busy ? this.sending : undefined;
    const clockView = this.#clockView(t);
    const locale = this.locale === "en" ? "en-GB" : this.locale === "es" ? "es-ES" : this.locale;
    const clockOpen =
      clockView !== undefined &&
      (!!this.api.beforeSelection || this.draft.reviewed || clockView.differs);
    const dialog = html`${
      clockView
        ? html`<wt-box-time-dialog
            required
            seconds
            .locale=${locale}
            .timeZone=${venue.timeZone}
            .open=${clockOpen}
            .view=${clockView}
            @wt-box-time-action=${(event: CustomEvent<{ action: BoxTimeAction }>) => this.#clockAction(event, clockView)}
            ><wt-language-chooser slot="help" .active=${locale} below-only></wt-language-chooser
          ></wt-box-time-dialog>`
        : nothing
    }`;
    if (this.api.beforeSelection)
      return html`${dialog}${problem === "second-clock" ? this.#wait.renderProblem({ ...t, secondClockDo: "", secondClockEnds: "" }, clock, this.locale, venue.timeZone, () => void this.#setClock()) : nothing}`;
    const action =
      sending === "yes" || sending === "device" || sending === "check-again" || clockOpen
        ? undefined
        : (sending ??
          (locked || problem === "in-use"
            ? undefined
            : this.error
              ? "tryAgain"
              : clock?.releaseBlocked ||
                  clock?.rangeBlocked ||
                  problem === "disagreement" ||
                  problem === "later"
                ? "compareAgain"
                : carrying && this.#wait.waiting
                  ? undefined
                  : "proceed"));
    const enabled = !sending && (action !== "proceed" || this.draft.reviewed);
    const failure = html`<wt-form-actions
      data-failed=${String(this.error)}
      .error=${this.error ? t.failed : ""}
      >${
        action
          ? html`<wt-button
              data-test="compare"
              variant=${enabled || sending ? "primary" : "secondary"}
              ?disabled=${!enabled}
              ?loading=${Boolean(sending)}
              @click=${() => {
                if (this.busy) return;
                const press = action === "proceed" && this.#wait.problem?.kind === "confirm";
                if (action === "proceed") this.#confirmed = true;
                void this.#run(false, press);
                this.sending = this.busy ? action : undefined;
              }}
              >${t[action]}</wt-button
            >`
          : nothing
      }${
        carrying || sending
          ? nothing
          : html`<wt-button
              slot="secondary"
              data-test="edit-details"
              variant="secondary"
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent("initial-edit-details", { bubbles: true, composed: true }),
                )}
              >${t.editDetails}</wt-button
            >`
      }
    </wt-form-actions>`;
    return html`<h2>${t.checkHeading}</h2>
      <dl class="details" data-test="venue-review" data-clock=${clock ? "read" : "reading"}>
        ${detailRow(t.environment, t[this.context.environment])}
        ${detailRow(t.country, countryNameFor(venue.country, this.locale))}
        ${detailRow(t.place, `${venue.name} · ${venue.city}`)} ${detailRow(t.taxId, venue.taxId)}
        ${detailRow(t.zone, formatZoneName(Date.now(), locale, venue.timeZone, "longGeneric"))}
      </dl>
      ${
        clock
          ? html`${clock.releaseBlocked ? html`<p role="status">${t.blocked}</p>` : nothing}${clock.rangeBlocked ? html`<p role="status">${t.rangeBlocked}</p>` : nothing}`
          : nothing
      }
      <label
        ><input
          name="setup-details-confirmed"
          type="checkbox"
          required
          .checked=${this.draft.reviewed}
          ?disabled=${locked || !clock}
          @change=${(e: Event) => this.#edit({ reviewed: (e.currentTarget as HTMLInputElement).checked })}
        />${t.detailsCorrect} *</label
      >
      ${this.#wait.renderProblem(
        {
          ...t,
          confirmWhy: t.confirmWhyProceedServer,
          ...(carrying ? {} : { secondClockEnds: "" }),
        },
        clock,
        this.locale,
        venue.timeZone,
        () => void this.#setClock(),
        undefined,
        { comparisonInDialog: clockView !== undefined },
      )}
      ${dialog} ${this.#wait.counting ? this.#wait.renderWait(t) : nothing} ${failure}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "vf-first-setup-hour": FirstSetupHour;
  }
}
