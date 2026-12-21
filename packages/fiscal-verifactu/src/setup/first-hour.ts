import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatZoneName } from "@waitron/shared";
import { countryNameFor } from "@waitron/country-packs";
import { baseStyles, draftScopeFor, type DraftScope, type MasterKeyBoxCopy } from "@waitron/ui";
import type {
  InitialSetupActions,
  InitialSetupRecoveryReference,
} from "@waitron/module/src/setup-contract.js";
import { packCoverLocaleFor } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import type { createRecoveryDelivery } from "../recovery-delivery.js";
import { WAITRON_ID_SISTEMA } from "../software.js";
import { isMinuteIdentity } from "../hour-identity.js";
import type { BoxTimeAction, BoxTimeView } from "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-master-key-box.js";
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
  focusNewScreen,
} from "./check-venue.js";
import { emergencyClockWords } from "./recovery-hour-words.js";
import { seriesPurposes, type FiscalSetupLocale } from "./strings.js";

interface Draft {
  reviewed: boolean;
  recoveryRevision: number;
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
const empty = (): Draft => ({ reviewed: false, recoveryRevision: 0 });
const shippedFirstHourStrings = {
  en: {
    ...clockWaitStrings.en,
    ...checkVenueStrings.en,
    rangeBlocked: "The date is outside the range Waitron supports.",
    place: "Place",
    confirmWhyProceedServer:
      "The box could not check its time over the internet. Check that the box's time below is right before you press Proceed.",
    secondClockDo:
      "Let the box keep its time over the internet, or open this page on a phone or till on the venue's network and enter the setup password.",
    secondClockEnds:
      "It carries on by itself once the box keeps its time over the internet, or on the phone if you carry on there.",
    next: "Recovery pack",
    packLead:
      "Download, print or copy the master key, then keep it somewhere safe, away from this box.",
    packWarning: "This is the only time the master key is shown.",
    showKey: "Show the master key",
    masterKey: "Master key",
    download: "Download",
    print: "Print",
    copy: "Copy",
    copied: "Copied.",
    copyFailed: "Copy did not work.",
    printFailed: "Your browser blocked printing.",
    confirmKept: "Continue",
    complete: "Recovery pack confirmed.",
    keyLost: "The box no longer holds the master key it made.",
    replace: "Make a new master key",
  },
  es: {
    ...clockWaitStrings.es,
    ...checkVenueStrings.es,
    rangeBlocked: "La fecha está fuera del intervalo que admite Waitron.",
    place: "Lugar",
    confirmWhyProceedServer:
      "El servidor no ha podido comprobar su hora por internet. Comprueba que la hora del servidor que aparece abajo es correcta antes de pulsar Continuar.",
    secondClockDo:
      "Deja que el servidor se ponga en hora por internet, o abre esta página desde un móvil o una caja del local y escribe la contraseña de la configuración.",
    secondClockEnds:
      "Sigue sola cuando el servidor se ponga en hora por internet, o en el móvil si sigues allí.",
    next: "Paquete de recuperación",
    packLead:
      "Descarga, imprime o copia la clave maestra y guárdala en un lugar seguro, lejos de este servidor.",
    packWarning: "Esta es la única vez que se muestra la clave maestra.",
    showKey: "Mostrar la clave maestra",
    masterKey: "Clave maestra",
    download: "Descargar",
    print: "Imprimir",
    copy: "Copiar",
    copied: "Copiada.",
    copyFailed: "No se ha podido copiar.",
    printFailed: "El navegador ha bloqueado la impresión.",
    confirmKept: "Continuar",
    complete: "Paquete de recuperación confirmado.",
    keyLost: "El servidor ya no guarda la clave maestra que creó.",
    replace: "Crear una clave maestra nueva",
  },
};

export const firstHourCa: Record<keyof typeof shippedFirstHourStrings.en, string> = {
  ...clockWaitCa,
  ...checkVenueCa,
  rangeBlocked: "La data queda fora de l’interval que admet Waitron.",
  place: "Local",
  confirmWhyProceedServer:
    "El servidor no ha pogut comprovar l’hora per internet. Comprova que l’hora del servidor que es mostra és correcta abans de prémer Continua.",
  secondClockDo:
    "Deixa que el servidor ajusti el rellotge per internet, o obre aquesta pàgina en un mòbil o una caixa de la xarxa del local i introdueix la contrasenya de configuració.",
  secondClockEnds:
    "La configuració continuarà automàticament quan el servidor ajusti el rellotge per internet, o al mòbil si continues des d’allà.",
  next: "Paquet de recuperació",
  packLead:
    "Descarrega, imprimeix o copia la clau mestra i guarda\u2011la en un lloc segur, lluny d’aquest servidor.",
  packWarning: "La clau mestra només es mostra aquesta vegada.",
  showKey: "Mostra la clau mestra",
  masterKey: "Clau mestra",
  download: "Descarrega",
  print: "Imprimeix",
  copy: "Copia",
  copied: "S’ha copiat.",
  copyFailed: "No s’ha pogut copiar la clau.",
  printFailed: "El navegador ha bloquejat la impressió.",
  confirmKept: "Continua",
  complete: "Paquet de recuperació confirmat.",
  keyLost: "El servidor ja no té la clau mestra que va crear.",
  replace: "Crea una clau mestra nova",
};

export const firstHourValencia = {
  ...clockWaitValencia,
  ...checkVenueValencia,
  rangeBlocked: "La data queda fora de l’interval que admet Waitron.",
  secondClockDo:
    "Deixa que el servidor ajuste el rellotge per internet, o obri esta pàgina en un mòbil o una caixa de la xarxa del local i introduïx la contrasenya de configuració.",
  secondClockEnds:
    "La configuració continuarà automàticament quan el servidor ajuste el rellotge per internet, o al mòbil si continues des d’allí.",
  packLead:
    "Descarrega, imprimix o copia la clau mestra i guarda\u2011la en un lloc segur, lluny d’este servidor.",
  packWarning: "La clau mestra només es mostra esta vegada.",
  print: "Imprimix",
} satisfies Partial<typeof firstHourCa>;

const translations = {
  ...shippedFirstHourStrings,
  "gl-ES": {
    ...clockWaitGl,
    ...checkVenueGl,
    rangeBlocked: "A data está fóra do intervalo que admite Waitron.",
    place: "Local",
    confirmWhyProceedServer:
      "O servidor non puido comprobar a hora por internet. Comproba que a hora do servidor que se amosa é correcta antes de premer Continúa.",
    secondClockDo:
      "Deixa que o servidor axuste o reloxo por internet ou abre esta páxina nun móbil ou nun punto de venda da rede do local e introduce o contrasinal de configuración.",
    secondClockEnds:
      "A configuración continuará automaticamente cando o servidor axuste o reloxo por internet ou no móbil se continúas desde alí.",
    next: "Paquete de recuperación",
    packLead:
      "Descarga, imprime ou copia a chave mestra e gárdaa nun lugar seguro, lonxe deste servidor.",
    packWarning: "A chave mestra só se amosa esta vez.",
    showKey: "Amosa a chave mestra",
    masterKey: "Chave mestra",
    download: "Descarga",
    print: "Imprime",
    copy: "Copia",
    copied: "Copiouse.",
    copyFailed: "Non se puido copiar a chave.",
    printFailed: "O navegador bloqueou a impresión.",
    confirmKept: "Continúa",
    complete: "Paquete de recuperación confirmado.",
    keyLost: "O servidor xa non ten a chave mestra que creou.",
    replace: "Crea unha chave mestra nova",
  },
  "ca-ES": firstHourCa,
  "ca-ES-valencia": { ...firstHourCa, ...firstHourValencia },
};

function setupWords(locale: FiscalSetupLocale) {
  const words = translations[locale];
  const start = emergencyClockWords[locale];
  return {
    ...words,
    chosen: words.next,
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
      fieldset {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-3);
        margin: var(--wt-space-4) 0;
        min-width: 0;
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
      a {
        color: var(--wt-color-primary-text);
        min-height: var(--wt-tap-min);
        display: inline-flex;
        align-items: center;
      }
      .pack-warning {
        margin: var(--wt-space-3) 0;
        padding: var(--wt-space-3) var(--wt-space-4);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-surface);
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
  @state() private pdfUrl?: string;
  @state() private keyUsed = false;
  /**
   * The box answered that it no longer holds the master key it made, as after a restart. Only then
   * may the step make a new one: a new key would orphan a master key the person already copied.
   */
  @state() private keyLost = false;
  @state() private masterKey?: { masterKey: string; masterKeyName: string };
  @state() private kept = false;
  #delivery?: ReturnType<typeof createRecoveryDelivery<void>>;
  #reference?: InitialSetupRecoveryReference;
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
  #seriesShown = false;
  #clockInFlight?: ClockView;
  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }
  override updated(): void {
    const shown = this.#wait.result?.status === "selected";
    if (shown && !this.#seriesShown)
      focusNewScreen(
        this.shadowRoot!,
        this.shadowRoot!.querySelector<HTMLElement>("[data-test=selected-hour] h2"),
      );
    this.#seriesShown = shown;
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (this.isConnected && !this.#scope) {
      this.#scope = draftScopeFor(this, {
        id: this,
        parent:
          this.getRootNode() instanceof ShadowRoot
            ? (this.getRootNode() as ShadowRoot).host
            : undefined,
        current: () => this.draft,
        snapshot: (v) => ({ ...v }),
        equal: (a, b) => a.reviewed === b.reviewed && a.recoveryRevision === b.recoveryRevision,
        restore: () => this.#clear(),
      }).scope;
      this.#scope.commit(empty());
    }
    if (changed.has("context") || changed.has("api")) {
      this.#clear();
      this.#tested = false;
      if (this.api?.beforeSelection) {
        this.draft.reviewed = true;
        this.#confirmed = true;
      }
      void this.#run();
    }
  }
  override disconnectedCallback(): void {
    ++this.#generation;
    this.#disposeDelivery();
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
  #disposeDelivery(): void {
    this.#delivery?.dispose();
    this.#delivery = undefined;
    this.#reference = undefined;
    this.pdfUrl = undefined;
    this.keyUsed = false;
    this.masterKey = undefined;
    this.kept = false;
  }
  #clear(): void {
    this.#disposeDelivery();
    this.keyLost = false;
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
        if (!this.draft.reviewed) return;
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
  async #preparePdf(replace = false): Promise<void> {
    const result = this.#wait.result;
    if (
      this.busy ||
      result?.status !== "selected" ||
      (!replace && this.pdfUrl) ||
      !(replace ? this.api.reissueNodeKey : this.api.stageNodeKey) ||
      !this.api.registerRecoveryDocument ||
      !this.api.confirmRecoveryDocument
    )
      return;
    const input = result.input;
    const { api, context, current } = this.#begin();
    this.busy = true;
    this.error = false;
    if (replace) {
      this.#disposeDelivery();
      this.draft = { ...this.draft, recoveryRevision: this.draft.recoveryRevision + 1 };
      this.#changed();
    }
    let delivery: ReturnType<typeof createRecoveryDelivery<void>> | undefined;
    try {
      const staged = replace ? await api.reissueNodeKey!() : await api.stageNodeKey!();
      if (!current()) return;
      const { createRecoveryDelivery } = await import("../recovery-delivery.js");
      if (!current()) return;
      delivery = createRecoveryDelivery(
        {
          kind: "waitron-recovery-document",
          version: 1,
          scope: {
            taxpayerNif: context.venue.taxId,
            environment: context.environment,
            softwareId: WAITRON_ID_SISTEMA,
          },
          taxpayerName: context.venue.legalName,
          venueName: context.venue.name,
          createdAt: new Date().toISOString(),
          nodeKey: { nodeId: staged.stage.nodeId, name: staged.stage.name },
        },
        { masterKey: staged.masterKey, masterKeyName: staged.masterKeyName },
        packCoverLocaleFor(this.locale),
        async () => {
          await api.confirmRecoveryDocument!(this.#reference!);
        },
        context.venue.timeZone,
      );
      const binding = await delivery.ready();
      if (!current()) return;
      const canonical = (v: unknown): string => {
        if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
        if (record(v))
          return `{${Object.keys(v)
            .sort()
            .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
            .join(",")}}`;
        return JSON.stringify(v);
      };
      const inputDigest = Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(input))),
        ),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      if (!current()) return;
      const reference = {
        stageId: staged.stage.stageId,
        inputDigest,
        bindingDigest: binding.bindingDigest,
        documentDigest: binding.documentDigest,
      };
      await api.registerRecoveryDocument!({ ...reference, statement: binding.statement });
      if (!current()) return;
      const url = await delivery.download();
      if (!current()) return;
      this.#reference = reference;
      this.#delivery = delivery;
      delivery = undefined;
      this.pdfUrl = url;
      this.masterKey = { masterKey: staged.masterKey, masterKeyName: staged.masterKeyName };
      this.keyLost = false;
    } catch (error) {
      if (!current()) return;
      if ((error as { code?: unknown } | null)?.code === "setup.node_key_lost") this.keyLost = true;
      else this.error = true;
    } finally {
      delivery?.dispose();
      if (current()) this.busy = false;
    }
  }
  async #keepPdf(): Promise<void> {
    if (this.busy || !this.keyUsed || !this.#delivery || this.kept) return;
    const generation = ++this.#generation,
      delivery = this.#delivery;
    this.busy = true;
    this.error = false;
    try {
      await delivery.kept();
      if (this.isConnected && generation === this.#generation) {
        this.kept = true;
        this.#scope?.commit({ ...this.draft });
      }
    } catch {
      if (this.isConnected && generation === this.#generation) this.error = true;
    } finally {
      if (this.isConnected && generation === this.#generation) this.busy = false;
    }
  }
  #packControls(
    t: (typeof firstHourStrings)[FiscalSetupLocale],
    made: { masterKey: string; masterKeyName: string },
    pdfUrl: string,
  ) {
    const copy: MasterKeyBoxCopy = {
      name: (name) => `${t.masterKey} · ${name}`,
      download: t.download,
      print: t.print,
      copy: t.copy,
      copied: t.copied,
      copyFailed: t.copyFailed,
      printFailed: t.printFailed,
    };
    return html`<wt-master-key-box
        data-test="master-key-box"
        .masterKey=${made.masterKey}
        .keyName=${made.masterKeyName}
        .pdfUrl=${pdfUrl}
        fileName="waitron-recovery-pack-1.pdf"
        .copy=${copy}
        @wt-master-key-used=${() => (this.keyUsed = true)}
      ></wt-master-key-box>
      ${
        this.keyUsed
          ? html`<wt-form-actions
              ><wt-button
                data-test="kept"
                variant=${this.kept ? "secondary" : "primary"}
                ?disabled=${this.busy || this.kept}
                @click=${() => void this.#keepPdf()}
                >${t.confirmKept}</wt-button
              ></wt-form-actions
            >`
          : nothing
      }
      ${this.kept ? html`<p role="status">${t.complete}</p>` : nothing}`;
  }
  override render() {
    const t = firstHourStrings[this.locale];
    const venue = this.context.venue,
      clock = this.comparison?.clock;
    const result = this.#wait.result;
    const locked = this.busy || result?.status === "selected";
    const carrying = this.#confirmed || this.#recordedWait;
    const problem = this.#wait.problem?.kind;
    const sending = this.busy ? this.sending : undefined;
    const clockView = this.#clockView(t);
    const locale = this.locale === "en" ? "en-GB" : this.locale === "es" ? "es-ES" : this.locale;
    const clockOpen = clockView !== undefined && (this.draft.reviewed || clockView.differs);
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
      return html`${dialog}${problem === "second-clock" ? html`<p role="status">${t.onBox}</p>` : nothing}`;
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
        result?.status === "selected" || carrying || sending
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
    if (result?.status === "selected")
      return html`<section aria-label=${t.next}>
          <div data-test="selected-hour" role="status">
            <h2 data-test="pack-heading" tabindex="-1">${t.chosen}</h2>
          </div>
          <p data-test="pack-lead">${t.packLead}</p>
          <p class="pack-warning" data-test="pack-warning">${t.packWarning}</p>
          ${
            this.pdfUrl && this.masterKey
              ? this.#packControls(t, this.masterKey, this.pdfUrl)
              : this.keyLost && this.api.reissueNodeKey
                ? html`<p data-test="key-lost">${t.keyLost}</p>
                    <wt-button
                      data-test="replace-key"
                      variant=${this.busy ? "secondary" : "primary"}
                      ?disabled=${this.busy}
                      @click=${() => void this.#preparePdf(true)}
                      >${t.replace}</wt-button
                    >`
                : html`<wt-button
                    data-test="prepare-pdf"
                    variant="primary"
                    ?disabled=${this.busy}
                    @click=${() => void this.#preparePdf()}
                    >${t.showKey}</wt-button
                  >`
          }
        </section>
        ${failure}`;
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
