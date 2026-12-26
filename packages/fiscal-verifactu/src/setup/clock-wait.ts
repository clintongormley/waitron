import { formatAbsoluteTime, formatZoneName } from "@waitron/shared";
import { html, nothing, type ReactiveControllerHost } from "lit";
import type { HourClockDecision } from "../hour-clock.js";
import "@waitron/ui/src/components/wt-button.js";
import { createWaitCountdown, formatRemaining, type WaitCountdown } from "./wait-countdown.js";
import { detailRow } from "./check-venue.js";
import type { FiscalSetupLocale } from "./strings.js";
import type { BoxTimeAction, BoxTimeView } from "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-box-time-dialog.js";
import "@waitron/ui/src/components/wt-language-chooser.js";

export function clockWindow(
  locale: FiscalSetupLocale,
  timeZone: string,
  view: BoxTimeView,
  onAction: (event: CustomEvent<{ action: BoxTimeAction }>) => void,
  message: unknown,
  firstSetup?: { required: boolean },
) {
  const language = locale === "en" ? "en-GB" : locale === "es" ? "es-ES" : locale;
  return html`<wt-box-time-dialog
    ?required=${firstSetup?.required}
    seconds
    .locale=${language}
    .timeZone=${timeZone}
    open
    .view=${view}
    @wt-box-time-action=${onAction}
  >
    ${firstSetup ? html`<wt-language-chooser slot="help" .active=${language} below-only></wt-language-chooser>` : nothing}
    ${message}
  </wt-box-time-dialog>`;
}

/** What a page explains instead of a name: design §6.5, "Every wait explains itself". */
export type ClockProblem =
  | { kind: "second-clock" }
  | { kind: "confirm" }
  | { kind: "disagreement" }
  | { kind: "later" | "in-use" }
  | { kind: "next-minute"; remainingMs: number; recheckInMs: number };

export type ClockWords = SharedClockWords &
  (
    | { secondClockDo: string; secondClockEnds: string; secondClockChoices?: never }
    | {
        secondClockChoices: readonly [string, string];
        secondClockDo?: never;
        secondClockEnds?: never;
      }
  );

export interface SharedClockWords {
  whyWait: string;
  nothingToDo: string;
  continuesIn: string;
  whySecondClock: string;
  onBox: string;
  whichCorrect: string;
  theServer: string;
  bothWrong: string;
  correctDevice: string;
  serverTime: string;
  thisDevice: string;
  unavailable: string;
  later: string;
  inUse: string;
  minuteTaken: string;
  newCodeIn: string;
  deviceSet: string;
  deviceSynchronised: string;
  deviceSameMachine: string;
  deviceLater: string;
  deviceFailed: string;
  laterAfterSet: string;
  confirmWhy: string;
  confirm: string;
  /** The answer that sets the box's clock from this device; `thisDevice` when a page names none. */
  deviceCorrect?: string;
}

type ClockRowWords = Pick<ClockWords, "serverTime" | "thisDevice" | "unavailable">;

/** `true` appends the zone's abbreviation; a function words the abbreviation into a phrase. */
type ZoneNaming = boolean | ((abbreviation: string, instantMs: number) => string);

export interface ClockComparison {
  id: string;
  clock: HourClockDecision;
}

export interface ClockWaitAnswer {
  status: "waiting";
  targetMs: number;
  remainingMs: number;
}

/** The wait words both setup pages share; each page adds the three that name its own devices. */
export const clockWaitStrings = {
  en: {
    whyWait: "Waiting to confirm the time, so no invoice series is ever repeated.",
    nothingToDo: "Nothing to do; keep this page open.",
    continuesIn: "Continues in",
    whySecondClock:
      "So no invoice series is ever repeated, the box checks its time over the internet, or you confirm it against this device's time.",
    onBox: "This screen is on the box itself, so it cannot confirm the time.",
    whichCorrect:
      "It is very important that the box's time is set correctly. Which time is correct:",
    theServer: "The box",
    bothWrong: "Both times are wrong",
    correctDevice: "Please correct the time on this device and then reconnect to the box.",
    serverTime: "Box time",
    thisDevice: "This device",
    unavailable: "Unavailable",
    later:
      "The invoice series cannot be created yet: this box's clock is earlier than a time it has already used for invoice series.",
    inUse: "The invoice series cannot be created. This is a fault in Waitron.",
    minuteTaken:
      "This invoice series code has already been used. Waitron creates a new one by itself when the countdown ends.",
    newCodeIn: "New invoice series in",
    deviceSet: "The box's time is now set from this device.",
    deviceSynchronised: "The box keeps its time over the internet, so its time is right.",
    deviceSameMachine: "This screen is on the box itself, so it cannot set the box's time.",
    deviceLater:
      "The box's time was not changed: this device's time is earlier than a time already used for this venue's invoice series, so it is probably wrong.",
    deviceFailed: "The box could not set its clock from this device.",
    laterAfterSet:
      "The invoice series cannot be created: the box's time is now earlier than a time already used for this venue's invoice series, so this device's time is probably wrong.",
    confirmWhy:
      "The box could not check its time over the internet. Check that both times below are right, then press Confirm the time.",
    confirm: "Confirm the time",
  },
  es: {
    whyWait: "Esperamos a confirmar la hora para que ninguna serie de facturas se repita.",
    nothingToDo: "No hace falta hacer nada; deja esta página abierta.",
    continuesIn: "Sigue en",
    whySecondClock:
      "Para que ninguna serie de facturas se repita, el servidor comprueba su hora por internet, o tú la confirmas con la hora de este dispositivo.",
    onBox: "Esta pantalla está en el propio servidor y no sirve para confirmar la hora.",
    whichCorrect: "Es muy importante que la hora del servidor sea correcta. ¿Cuál es la correcta?",
    theServer: "El servidor",
    bothWrong: "Las dos horas están mal",
    correctDevice: "Corrige la hora de este dispositivo y vuelve a conectarte al servidor.",
    serverTime: "Hora del servidor",
    thisDevice: "Este dispositivo",
    unavailable: "No disponible",
    later:
      "Todavía no se pueden crear las series de facturas: la hora de este servidor es anterior a una hora que ya usó para series de facturas.",
    inUse: "No se pueden crear las series de facturas. Es un fallo de Waitron.",
    minuteTaken:
      "Este código de serie de facturas ya se ha usado. Waitron creará otro por sí solo cuando termine la cuenta atrás.",
    newCodeIn: "Nueva serie de facturas en",
    deviceSet: "La hora del servidor ya está puesta desde este dispositivo.",
    deviceSynchronised: "El servidor se pone en hora por internet, así que su hora es correcta.",
    deviceSameMachine: "Esta pantalla está en el propio servidor, así que no puede poner su hora.",
    deviceLater:
      "La hora del servidor no ha cambiado: la hora de este dispositivo es anterior a una hora que ya se usó para las series de facturas de este local, así que probablemente está mal.",
    deviceFailed: "El servidor no ha podido ponerse en hora con este dispositivo.",
    laterAfterSet:
      "No se pueden crear las series de facturas: la hora del servidor es ahora anterior a una hora que ya se usó para las series de facturas de este local, así que probablemente la hora de este dispositivo está mal.",
    confirmWhy:
      "El servidor no ha podido comprobar su hora por internet. Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora.",
    confirm: "Confirmar la hora",
  },
} satisfies Record<"en" | "es", SharedClockWords>;

export const clockWaitCa: Record<keyof typeof clockWaitStrings.en, string> = {
  whyWait: "S’està esperant que es confirmi l’hora perquè no es repeteixi cap sèrie de factures.",
  nothingToDo: "Deixa aquesta pàgina oberta.",
  continuesIn: "Continua d’aquí a",
  whySecondClock:
    "Per no repetir cap sèrie de factures, el servidor comprova l’hora per internet o tu la confirmes amb l’hora d’aquest dispositiu.",
  onBox: "Aquesta pantalla és del mateix servidor i no serveix per confirmar l’hora.",
  whichCorrect:
    "És molt important que l’hora del servidor sigui correcta. Quina hora és la correcta?",
  theServer: "El servidor",
  bothWrong: "Cap de les dues hores és correcta",
  correctDevice: "Corregeix l’hora d’aquest dispositiu i torna’t a connectar al servidor.",
  serverTime: "Hora del servidor",
  thisDevice: "Aquest dispositiu",
  unavailable: "No disponible",
  later:
    "Encara no es poden crear les sèries de factures. El rellotge del servidor marca una hora anterior a una que ja s’ha fet servir per crear sèries.",
  inUse: "No es poden crear les sèries de factures per un error de Waitron.",
  minuteTaken:
    "Aquest codi de sèrie ja s’ha fet servir. Waitron en crearà un de nou quan s’acabi el compte enrere.",
  newCodeIn: "Sèrie de factures nova d’aquí a",
  deviceSet: "El rellotge del servidor s’ha ajustat a l’hora d’aquest dispositiu.",
  deviceSynchronised: "El servidor ajusta el rellotge per internet i l’hora és correcta.",
  deviceSameMachine: "Aquesta pantalla és del mateix servidor i no pot ajustar-ne el rellotge.",
  deviceLater:
    "L’hora del servidor no ha canviat. L’hora d’aquest dispositiu és anterior a una que ja s’ha fet servir per crear sèries de factures del local i probablement és incorrecta.",
  deviceFailed: "El servidor no ha pogut ajustar el rellotge a l’hora d’aquest dispositiu.",
  laterAfterSet:
    "No es poden crear les sèries de factures. El servidor ara marca una hora anterior a una que ja s’ha fet servir per crear sèries del local. Probablement l’hora d’aquest dispositiu és incorrecta.",
  confirmWhy:
    "El servidor no ha pogut comprovar l’hora per internet. Comprova que les dues hores que es mostren són correctes i prem Confirma l’hora.",
  confirm: "Confirma l’hora",
};

export const clockWaitEu: typeof clockWaitCa = {
  serverTime: "Waitron zerbitzariaren ordua",
  thisDevice: "Gailu hau",
  unavailable: "Ez dago erabilgarri",
  whyWait: "Ordua berretsi zain, faktura-serierik ez errepikatzeko.",
  nothingToDo: "Utzi orri hau irekita.",
  continuesIn: "Jarraitzeko falta den denbora",
  whySecondClock:
    "Faktura-serierik ez errepikatzeko, Waitron zerbitzariak Internet bidez egiaztatzen du ordua edo zuk berresten duzu gailu honen orduarekin.",
  onBox: "Pantaila hau Waitron zerbitzariarena da eta ezin da erabili ordua berresteko.",
  whichCorrect:
    "Oso garrantzitsua da Waitron zerbitzariaren ordua zuzena izatea. Zein da ordu zuzena?",
  theServer: "Waitron zerbitzaria",
  bothWrong: "Bi orduak oker daude",
  correctDevice: "Zuzendu gailu honen ordua eta konektatu berriro Waitron zerbitzariarekin.",
  later:
    "Oraindik ezin dira faktura-serieak sortu. Waitron zerbitzariaren ordua serieak sortzeko erabilitako ordu bat baino lehenagokoa da.",
  inUse: "Waitronen akats baten ondorioz ezin dira faktura-serieak sortu.",
  minuteTaken:
    "Serie-kode hau erabilita dago. Waitronek beste bat sortuko du atzerako kontaketa amaitzean.",
  newCodeIn: "Faktura-serie berria sortzeko falta den denbora",
  deviceSet: "Waitron zerbitzariaren erlojua gailu honen ordura doitu da.",
  deviceSynchronised: "Waitron zerbitzariak Internet bidez doitzen du erlojua eta ordua zuzena da.",
  deviceSameMachine: "Pantaila hau Waitron zerbitzariarena da eta ezin du haren erlojua doitu.",
  deviceLater:
    "Waitron zerbitzariaren ordua ez da aldatu. Gailu honen ordua lokaleko faktura-serieak sortzeko erabilitako ordu bat baino lehenagokoa da eta ziurrenik oker dago.",
  deviceFailed: "Waitron zerbitzariak ezin izan du erlojua gailu honen ordura doitu.",
  laterAfterSet:
    "Ezin dira faktura-serieak sortu. Waitron zerbitzariaren oraingo ordua lokaleko serieak sortzeko erabilitako ordu bat baino lehenagokoa da. Ziurrenik gailu honen ordua oker dago.",
  confirmWhy:
    "Waitron zerbitzariak ezin izan du ordua Internet bidez egiaztatu. Egiaztatu bi orduak zuzenak direla eta sakatu «Berretsi ordua».",
  confirm: "Berretsi ordua",
};

export const clockWaitGl: typeof clockWaitCa = {
  serverTime: "Hora do servidor",
  thisDevice: "Este dispositivo",
  unavailable: "Non dispoñible",
  whyWait: "Agardando a que se confirme a hora para non repetir ningunha serie de facturas.",
  nothingToDo: "Deixa esta páxina aberta.",
  continuesIn: "Continúa dentro de",
  whySecondClock:
    "Para non repetir ningunha serie de facturas, o servidor comproba a hora por internet ou confírmala ti coa hora deste dispositivo.",
  onBox: "Esta pantalla é do propio servidor e non serve para confirmar a hora.",
  whichCorrect: "É moi importante que a hora do servidor sexa correcta. Cal é a hora correcta?",
  theServer: "O servidor",
  bothWrong: "Ningunha das dúas horas é correcta",
  correctDevice: "Corrixe a hora deste dispositivo e volve conectar co servidor.",
  later:
    "Aínda non se poden crear as series de facturas. O reloxo do servidor marca unha hora anterior a outra que xa se usou para crear series.",
  inUse: "Non se poden crear as series de facturas por un erro de Waitron.",
  minuteTaken: "Este código de serie xa se usou. Waitron creará outro cando remate a conta atrás.",
  newCodeIn: "Nova serie de facturas dentro de",
  deviceSet: "O reloxo do servidor axustouse á hora deste dispositivo.",
  deviceSynchronised: "O servidor axusta o reloxo por internet e a hora é correcta.",
  deviceSameMachine: "Esta pantalla é do propio servidor e non pode axustar o seu reloxo.",
  deviceLater:
    "A hora do servidor non cambiou. A hora deste dispositivo é anterior a outra que xa se usou para crear series de facturas do local e probablemente sexa incorrecta.",
  deviceFailed: "O servidor non puido axustar o reloxo á hora deste dispositivo.",
  laterAfterSet:
    "Non se poden crear as series de facturas. O servidor marca agora unha hora anterior a outra que xa se usou para crear series do local. Probablemente a hora deste dispositivo sexa incorrecta.",
  confirmWhy:
    "O servidor non puido comprobar a hora por internet. Comproba que as dúas horas que se amosan son correctas e preme Confirma a hora.",
  confirm: "Confirma a hora",
};

export const clockWaitValencia = {
  whyWait: "S’està esperant que es confirme l’hora perquè no es repetisca cap sèrie de factures.",
  nothingToDo: "Deixa esta pàgina oberta.",
  continuesIn: "Continua d’ací a",
  whySecondClock:
    "Per a no repetir cap sèrie de factures, el servidor comprova l’hora per internet o tu la confirmes amb l’hora d’este dispositiu.",
  onBox: "Esta pantalla és del mateix servidor i no servix per a confirmar l’hora.",
  whichCorrect:
    "És molt important que l’hora del servidor siga correcta. Quina hora és la correcta?",
  correctDevice: "Corregix l’hora d’este dispositiu i torna’t a connectar al servidor.",
  thisDevice: "Este dispositiu",
  later:
    "Encara no es poden crear les sèries de factures. El rellotge del servidor marca una hora anterior a una que ja s’ha fet servir per a crear sèries.",
  minuteTaken:
    "Este codi de sèrie ja s’ha fet servir. Waitron en crearà un de nou quan s’acabe el compte arrere.",
  newCodeIn: "Sèrie de factures nova d’ací a",
  deviceSet: "El rellotge del servidor s’ha ajustat a l’hora d’este dispositiu.",
  deviceSynchronised: "El servidor ajusta el rellotge per internet i l’hora és correcta.",
  deviceSameMachine: "Esta pantalla és del mateix servidor i no pot ajustar-ne el rellotge.",
  deviceLater:
    "L’hora del servidor no ha canviat. L’hora d’este dispositiu és anterior a una que ja s’ha fet servir per a crear sèries de factures del local i probablement és incorrecta.",
  deviceFailed: "El servidor no ha pogut ajustar el rellotge a l’hora d’este dispositiu.",
  laterAfterSet:
    "No es poden crear les sèries de factures. El servidor ara marca una hora anterior a una que ja s’ha fet servir per a crear sèries del local. Probablement l’hora d’este dispositiu és incorrecta.",
} satisfies Partial<typeof clockWaitCa>;

export const clockRowStrings = {
  en: clockWaitStrings.en,
  es: clockWaitStrings.es,
  "ca-ES": clockWaitCa,
  "ca-ES-valencia": { ...clockWaitCa, ...clockWaitValencia },
  "eu-ES": clockWaitEu,
  "gl-ES": clockWaitGl,
  "eu-ES": {
    serverTime: "Waitron zerbitzariaren ordua",
    thisDevice: "Gailu hau",
    unavailable: "Ez dago erabilgarri",
  },
} satisfies Record<string, ClockRowWords>;

/** "02:30": the taken-minute wait's figure, `formatRemaining` with two-digit minutes. */
export function remainingAsClock(ms: number): string {
  return formatRemaining(ms).padStart(5, "0");
}

export const RECHECK_POLL_MS = 15_000;

export const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** A whole millisecond a `Date` can hold. */
const instantMs = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Math.abs(value as number) <= 8_640_000_000_000_000;

const countable = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

export function validWait(result: Record<string, unknown>): boolean {
  return (
    instantMs(result.targetMs) &&
    typeof result.remainingMs === "number" &&
    Number.isFinite(result.remainingMs) &&
    result.remainingMs >= 0
  );
}

/** The explanation a refusal from the box carries; undefined for any other error. */
export function clockProblem(error: unknown): ClockProblem | undefined {
  if (!record(error) || error.code !== "sif.allocation_invalid" || !record(error.params))
    return undefined;
  const { reason, remainingMs, recheckInMs } = error.params;
  if (reason === "second_clock_missing") return { kind: "second-clock" };
  if (reason === "confirmation_required") return { kind: "confirm" };
  if (reason === "clock_disagreement") return { kind: "disagreement" };
  if (reason === "minute_not_later") return { kind: "later" };
  if (reason !== "minute_in_use") return undefined;
  return countable(recheckInMs) && countable(remainingMs) && recheckInMs <= remainingMs
    ? { kind: "next-minute", remainingMs, recheckInMs }
    : // A fault in Waitron: a stored pick found taken, or a wait whose times cannot be read.
      { kind: "in-use" };
}

/** Asks the box for a clock challenge, then for its comparison with this browser's time. */
export async function readClocks(
  send: (proposal: unknown) => Promise<unknown>,
): Promise<ClockComparison> {
  const challenge = await send({ action: "clock-challenge" });
  if (!record(challenge) || typeof challenge.id !== "string") throw new Error("invalid challenge");
  const compared = await send({
    action: "compare-clocks",
    browser: { challengeId: challenge.id, instantMs: Date.now() },
  });
  if (
    !record(compared) ||
    typeof compared.id !== "string" ||
    !record(compared.clock) ||
    !Array.isArray(compared.clock.usable) ||
    !Array.isArray(compared.clock.unavailable)
  )
    throw new Error("invalid comparison");
  return compared as unknown as ClockComparison;
}

type DeviceClock =
  { status: "sending" } | { status: "set" } | { status: "refused"; reason: string };

/** Asks the box for a fresh clock challenge, then to set its clock from this browser's time. */
async function sendDeviceClock(
  send: (proposal: unknown) => Promise<unknown>,
): Promise<{ status: "set" } | { status: "refused"; reason: string }> {
  const challenge = await send({ action: "clock-challenge" });
  if (!record(challenge) || typeof challenge.id !== "string") throw new Error("invalid challenge");
  const answer = await send({
    action: "set-clock",
    browser: { challengeId: challenge.id, instantMs: Date.now() },
  });
  if (record(answer) && answer.status === "set") return { status: "set" };
  if (record(answer) && answer.status === "refused" && typeof answer.reason === "string")
    return { status: "refused", reason: answer.reason };
  throw new Error("invalid clock set");
}

const deviceRefusal = (words: ClockWords, reason: string): string =>
  reason === "synchronised" || reason === "not_stopped"
    ? words.deviceSynchronised
    : reason === "same_machine"
      ? words.deviceSameMachine
      : reason === "later"
        ? words.deviceLater
        : words.deviceFailed;

/** Checks again every 15 seconds; starting it again while it runs keeps its rhythm. */
function createRecheckPoll(host: ReactiveControllerHost, run: () => void) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  host.addController({ hostDisconnected: stop });
  return {
    get running() {
      return timer !== undefined;
    },
    start() {
      timer ??= setInterval(run, RECHECK_POLL_MS);
    },
    stop,
  };
}

/**
 * What a setup page explains about the clocks — a problem, the server's answer, or neither — and
 * the two timers that run `recheck` by themselves.
 */
export class ClockWait<Selected extends { status: "selected" }> {
  readonly #host: ReactiveControllerHost;
  readonly #countdown: WaitCountdown;
  readonly #poll: ReturnType<typeof createRecheckPoll>;
  #problem: ClockProblem | undefined;
  #result: Selected | ClockWaitAnswer | undefined;
  /** Reached this wait through a taken minute: kept by the box's wait that follows. */
  #minuteTaken = false;
  /** The person answered which clock is correct, for the disagreement on screen. */
  #answered = false;
  /** This device's request to set the box's clock, and what the box answered. */
  #device: DeviceClock | undefined;
  /** The box's clock was set from this device while this page was open. */
  #setHere = false;
  /**
   * Confirm the time was pressed. Only `show()` with nothing clears it, which a page calls when the
   * person starts again; a new page starts without it.
   * Until then the automatic re-checks after a press keep sending `confirmed: true`.
   */
  #pressed = false;

  constructor(host: ReactiveControllerHost, recheck: () => void) {
    this.#host = host;
    this.#countdown = createWaitCountdown(host, recheck);
    this.#poll = createRecheckPoll(host, recheck);
  }

  get problem(): ClockProblem | undefined {
    return this.#problem;
  }

  get result(): Selected | ClockWaitAnswer | undefined {
    return this.#result;
  }

  get answered(): boolean {
    return this.#answered;
  }

  /** Counting down, to the box's wait or through a taken minute. */
  get counting(): boolean {
    return this.#result?.status === "waiting" || this.#problem?.kind === "next-minute";
  }

  /** Counting down or waiting for a second clock. */
  get waiting(): boolean {
    return this.counting || this.#problem?.kind === "second-clock";
  }

  /** Replaces what the page explains: a problem, a server answer, or neither. */
  show(problem?: ClockProblem, result?: Selected | ClockWaitAnswer): void {
    this.#countdown.stop();
    this.#poll.stop();
    this.#minuteTaken =
      problem?.kind === "next-minute" ||
      (this.#minuteTaken && problem === undefined && result?.status === "waiting");
    this.#problem = problem;
    this.#result = result;
    this.#answered = false;
    if (problem === undefined && result === undefined) this.#pressed = false;
    if (this.#device?.status !== "set" || (problem === undefined && result === undefined))
      this.#device = undefined;
    this.#host.requestUpdate();
    if (problem?.kind === "next-minute")
      this.#countdown.start(problem.remainingMs, problem.recheckInMs);
    else if (result?.status === "waiting") this.#countdown.start(result.remainingMs);
  }

  waitForSecondClock(): void {
    this.#result = undefined;
    this.#minuteTaken = false;
    this.#countdown.stop();
    this.#problem = { kind: "second-clock" };
    this.#poll.start();
    this.#host.requestUpdate();
  }

  /**
   * Shows what a failed request means. A check the page made by itself (`automatic`) that ends in
   * a `TypeError` with no code — what a request throws when it or its answer is lost on the
   * network, though any other `TypeError` with no code takes the same path — leaves a countdown or
   * second-clock wait up and starts the 15-second re-check; the next `show` stops it.
   */
  settle(error: unknown, automatic: boolean, fail: (error: unknown) => void): void {
    const problem = clockProblem(error);
    if (problem?.kind === "second-clock") this.waitForSecondClock();
    else if (problem) this.show(problem);
    else if (
      automatic &&
      (this.#poll.running || this.counting) &&
      error instanceof TypeError &&
      (error as { code?: unknown }).code === undefined
    )
      this.#poll.start();
    else {
      this.show();
      fail(error);
    }
  }

  /**
   * Sets the box's clock from this device's time. True when the page should compare the clocks
   * again: the clock was set, or it already agreed. A failed request or an answer it cannot read is
   * thrown for the page to show.
   */
  async setFromDevice(send: (proposal: unknown) => Promise<unknown>): Promise<boolean> {
    const pending = { status: "sending" } as const;
    this.#device = pending;
    this.#host.requestUpdate();
    let answer: Awaited<ReturnType<typeof sendDeviceClock>>;
    try {
      answer = await sendDeviceClock(send);
    } catch (error) {
      if (this.#device === pending) {
        this.#device = undefined;
        this.#host.requestUpdate();
      }
      throw error;
    }
    if (this.#device !== pending) return false;
    if (answer.status === "set") this.#setHere = true;
    this.#device = answer.status === "set" || answer.reason !== "agrees" ? answer : undefined;
    this.#host.requestUpdate();
    return this.#device?.status !== "refused";
  }

  /** A press of Confirm the time: compares the clocks again, with a fresh challenge. */
  async confirm(send: (proposal: unknown) => Promise<unknown>): Promise<ClockComparison> {
    const comparison = await readClocks(send);
    this.#pressed = true;
    return comparison;
  }

  /**
   * What a page sends to name the series from a comparison with a second clock: with the internet's
   * time among the clocks, the comparison alone; once the person has confirmed — Confirm the time,
   * or This device set the box's clock — with `confirmed: true`. Otherwise undefined, after showing
   * the disagreement or the times to confirm.
   */
  toSelect(comparison: ClockComparison): { comparisonId: string; confirmed?: true } | undefined {
    const { clock } = comparison;
    if (clock.disagreement) return void this.show({ kind: "disagreement" });
    if (clock.usable.some((r) => r.source === "internet")) return { comparisonId: comparison.id };
    if (this.#pressed || this.#device?.status === "set")
      return { comparisonId: comparison.id, confirmed: true };
    this.show({ kind: "confirm" });
    return undefined;
  }

  renderWait(words: ClockWords) {
    return renderWait(words, this.#countdown, this.#minuteTaken);
  }

  comparisonView(
    clock: HourClockDecision | undefined,
    words: ClockWords,
  ): Extract<BoxTimeView, { kind: "ask" }> | undefined {
    const problem = this.problem?.kind;
    if (problem !== "confirm" && problem !== "disagreement") return;
    const readings = clock?.usable;
    const box = readings?.find((reading) => reading.source === "box");
    const device = readings?.find((reading) => reading.source === "browser");
    if (!box || (!device && problem === "disagreement")) return;
    return {
      kind: "ask",
      boxAt: middle(box),
      deviceAt: device && middle(device),
      differs: problem === "disagreement",
      correcting: this.answered,
      checkAgain: true,
      error: this.deviceError(words),
    };
  }

  showDeviceCorrection(): void {
    this.#answered = true;
    this.#host.requestUpdate();
  }

  laterMessage(words: ClockWords): string {
    return this.#setHere ? words.laterAfterSet : words.later;
  }

  deviceError(words: ClockWords): string | undefined {
    const device = this.#device;
    return device?.status === "refused" ? deviceRefusal(words, device.reason) : undefined;
  }

  renderProblem(
    words: ClockWords,
    clock: HourClockDecision | undefined,
    locale: FiscalSetupLocale,
    timeZone: string,
    setClock?: () => void,
    confirm?: { press: () => void; busy: boolean },
    shown: { named?: ZoneNaming; note?: string; comparisonInDialog?: boolean } = {},
  ) {
    const device = this.#device;
    const problem = renderClockProblem(
      shown.comparisonInDialog ? undefined : this.#problem,
      { ...words, later: this.laterMessage(words) },
      clock,
      {
        answered: this.#answered,
        answer: () => this.showDeviceCorrection(),
        device: {
          set: setClock,
          sending: device?.status === "sending",
          line: this.deviceError(words),
        },
        confirm,
      },
      { locale, timeZone, ...shown },
    );
    return device?.status === "set" && this.#result?.status !== "selected"
      ? html`<p role="status" data-test="device-clock">${words.deviceSet}</p>
          ${problem}`
      : problem;
  }
}

const sentence = (words: string) => (words ? html`<p>${words}</p>` : nothing);

export function browserOnBox(clock: HourClockDecision | undefined) {
  return clock?.unavailable.some((r) => r.source === "browser" && r.reason === "same_machine");
}

export function renderClockProblem(
  problem: ClockProblem | undefined,
  words: ClockWords,
  clock: HourClockDecision | undefined,
  choice: {
    answered: boolean;
    answer: () => void;
    /** This device's answer: offered when the page can set the box's clock (`set`). */
    device?: { set: (() => void) | undefined; sending: boolean; line: string | undefined };
    /** Confirm the time: drawn when the page offers it. */
    confirm?: { press: () => void; busy: boolean };
  },
  place?: { locale: FiscalSetupLocale; timeZone: string; named?: ZoneNaming; note?: string },
) {
  const rows =
    clock && place
      ? html`<dl class="details" data-test="clock-times">
            ${renderClockRows(clock, words, place.locale, place.timeZone, place.named)}
          </dl>
          ${place.note ? html`<p data-test="zone-note">${place.note}</p>` : nothing}`
      : nothing;
  if (problem?.kind === "second-clock") {
    const onBox = browserOnBox(clock) ? html`<p>${words.onBox}</p>` : nothing;
    const choices = words.secondClockChoices;
    return choices
      ? html`<section data-test="clock-wait">
          <p role="status">${words.whySecondClock}</p>
          <ul>
            ${choices.map((line) => html`<li>${line}</li>`)}
          </ul>
          ${onBox}
        </section>`
      : html`<section data-test="clock-wait">
          <p role="status">${words.whySecondClock}</p>
          ${onBox} ${sentence(words.secondClockDo)} ${sentence(words.secondClockEnds)}
        </section>`;
  }
  if (problem?.kind === "confirm")
    return html`<section data-test="clock-confirm">
      <p role="status">${words.confirmWhy}</p>
      ${rows}
      ${
        choice.confirm
          ? html`<div class="choices">
              <wt-button
                data-test="confirm-time"
                variant="primary"
                ?disabled=${choice.confirm.busy}
                ?loading=${choice.confirm.busy}
                @click=${choice.confirm.press}
                >${words.confirm}</wt-button
              >
            </div>`
          : nothing
      }
    </section>`;
  if (problem?.kind === "disagreement") {
    const device = choice.device;
    const choices = [
      ["server-correct", words.theServer, () => choice.answer()],
      ...(device?.set
        ? ([["device-correct", words.deviceCorrect ?? words.thisDevice, device.set]] as const)
        : []),
      ["both-wrong", words.bothWrong, () => choice.answer()],
    ] as const;
    return html`<section data-test="clock-refused">
      ${
        choice.answered
          ? html`<p role="status" data-test="correct-device">${words.correctDevice}</p>`
          : html`<p role="status" id="which-correct">${words.whichCorrect}</p>`
      }
      ${rows}
      ${
        choice.answered
          ? nothing
          : html`<div class="choices" role="group" aria-labelledby="which-correct">
              ${choices.map(
                ([test, label, press]) =>
                  html`<wt-button
                    data-test=${test}
                    variant="secondary"
                    ?disabled=${device?.sending}
                    ?loading=${device?.sending && test === "device-correct"}
                    @click=${press}
                    >${label}</wt-button
                  >`,
              )}
            </div>`
      }
      ${device?.line ? html`<p role="status" data-test="device-clock">${device.line}</p>` : nothing}
    </section>`;
  }
  if (problem?.kind === "later" || problem?.kind === "in-use")
    return html`<p
      role="status"
      data-test=${problem.kind === "later" ? "minute-not-later" : "minute-in-use"}
    >
      ${problem.kind === "later" ? words.later : words.inUse}
    </p>`;
  return nothing;
}

export const middle = (reading: { lowerMs: number; upperMs: number }) =>
  (reading.lowerMs + reading.upperMs) / 2;

/**
 * The clock step's rows: the server's time and this device's. When another clock reads the
 * server's minute the rows show seconds too.
 */
export function renderClockRows(
  clock: HourClockDecision,
  words: ClockRowWords,
  locale: FiscalSetupLocale | "eu-ES",
  timeZone: string,
  named: ZoneNaming = false,
) {
  const language = locale === "en" ? "en-GB" : locale === "es" ? "es-ES" : locale;
  const minutes = (ms: number) => formatAbsoluteTime(ms, language, { timeZone });
  const zone = (ms: number) => {
    if (!named) return "";
    const abbreviation = formatZoneName(ms, language, timeZone);
    return named === true ? ` ${abbreviation}` : `, ${named(abbreviation, ms)}`;
  };
  const box = clock.usable.find((r) => r.source === "box");
  const boxMinute = box && minutes(middle(box));
  const seconds = clock.usable.some((r) => r !== box && minutes(middle(r)) === boxMinute);
  const at = (source: HourClockDecision["usable"][number]["source"]) => {
    const reading = clock.usable.find((r) => r.source === source);
    if (reading === undefined) return words.unavailable;
    const ms = middle(reading);
    return formatAbsoluteTime(ms, language, { timeZone, seconds }) + zone(ms);
  };
  return html`${detailRow(words.serverTime, at("box"))}${detailRow(words.thisDevice, at("browser"))}`;
}

function renderWait(words: ClockWords, countdown: WaitCountdown, minuteTaken: boolean) {
  return html`<section data-test="hour-wait">
    ${
      minuteTaken
        ? html`<p role="status" data-test="minute-taken">${words.minuteTaken}</p>`
        : html`<p role="status">${words.whyWait}</p>`
    }
    ${sentence(words.nothingToDo)}
    ${
      countdown.remainingMs === undefined
        ? nothing
        : html`<p>
            ${minuteTaken ? words.newCodeIn : words.continuesIn}
            <span role="timer" data-test="remaining"
              >${
                minuteTaken
                  ? remainingAsClock(countdown.remainingMs)
                  : formatRemaining(countdown.remainingMs)
              }</span
            >
          </p>`
    }
  </section>`;
}
