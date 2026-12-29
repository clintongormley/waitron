import { LitElement, css, html, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { TickingClock, baseStyles, visuallyHiddenStyles } from "@waitron/ui";
import { progressWord } from "@waitron/ui/src/i18n/progress-words.js";
import { progressSteps, progressStepsStyles } from "@waitron/ui/src/progress-steps.js";
import { isRecoveryAnswer } from "@waitron/ui/src/recovery-answer.js";
import type { DashboardApi } from "../api/client.js";
import type { GoLiveView } from "../api/servers-api.js";
import { codeOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { lacksTheRight, type GoLiveError } from "./go-live-causes.js";

/** `stopped`: the box still holds Preparation closed. `refused`: the person may no longer go live. */
export type GoLiveEnded =
  | { live: true }
  | { failed: GoLiveError; stopped: boolean; pressed?: GoLiveView["pressed"] }
  | { refused: true };

const ASK_EVERY_MS = 2_000;
const LONG_RESTART_MS = 60_000;
const STEPS = ["checking", "saving", "restarting"] as const;
type Step = (typeof STEPS)[number];
/** Preparation is back and knows of no run: the box restarted before live was saved. */
export const UNKNOWN: GoLiveError = { code: "server.internal", params: {} };

/** Whether a question failed because the box's start did: its own page at `/` says so. */
export async function startFailed(api: DashboardApi, error: unknown): Promise<boolean> {
  if (isUnreachableReadError(error)) return false;
  return isRecoveryAnswer(await api.getRecoveryStatus().catch(() => undefined));
}

/** The three steps, the first `reached` of them done. `long`: the one it is on takes longer. */
export function goLiveSteps(reached: number, long = false) {
  const steps = STEPS.map((name, at) => {
    const state = at < reached ? "done" : at === reached ? "working" : "waiting";
    const label =
      long && at === reached
        ? "go_live.restart_long"
        : state === "done"
          ? (`go_live.${name}_done` as const)
          : (`go_live.${name}` as const);
    return { name, label: t(label), state } as const;
  });
  return progressSteps(steps, currentLocale());
}
export const ALL_STEPS = STEPS.length;

/** Follows a Go live to its end by asking the box. Emits `go-live-ended` once, with a
 * `GoLiveEnded`; a box whose start failed gets the browser instead. */
@customElement("dashboard-go-live-progress")
export class GoLiveProgress extends LitElement {
  static override styles = [
    baseStyles,
    progressStepsStyles,
    css`
      :host {
        display: block;
      }
      p {
        margin: 0 0 var(--wt-space-3);
      }
      [role="status"] {
        ${visuallyHiddenStyles}
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** The box's answer that the page opened with, or the press got. */
  @property({ attribute: false }) from!: GoLiveView;
  @property({ attribute: false }) page: Pick<Location, "assign"> = location;
  @state() private step: Step = "checking";
  /** The steps that the last change finished. */
  @state() private finished: readonly Step[] = [];
  @state() private longRestart = false;
  /** The last answer said that the box is stopping, so silence now is its restart. */
  #stopping = false;
  #restartingSince = 0;
  #over = false;
  readonly #asking = new TickingClock(this, ASK_EVERY_MS, undefined, { startOnConnect: false });

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#askIn();
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("from")) this.#show(this.from);
  }

  #askIn(): void {
    if (!this.#over) this.#asking.schedule(() => void this.#ask());
  }

  async #ask(): Promise<void> {
    try {
      const run = await this.api.getGoLive();
      if (!this.isConnected) return;
      const stopped = run.shutdown.goLive === true;
      const { error: failed = UNKNOWN, pressed } = run;
      if (run.status === "failed") this.#end({ failed, stopped, pressed });
      else if (run.status !== "idle") this.#show(run);
      else {
        const page = await this.api.getGoLivePage(true);
        if (!this.isConnected) return;
        if ("live" in page) this.#end({ live: true });
        else if (!("running" in page)) this.#end({ failed: UNKNOWN, stopped });
      }
    } catch (error) {
      if (!this.isConnected) return;
      if (lacksTheRight(codeOf(error))) return this.#end({ refused: true });
      if (this.#stopping) this.#reach("restarting");
      const over = await startFailed(this.api, error);
      if (!this.isConnected) return;
      if (over) {
        this.#over = true;
        this.page.assign("/");
      }
    }
    this.longRestart =
      this.step === "restarting" && performance.now() - this.#restartingSince >= LONG_RESTART_MS;
    this.#askIn();
  }

  #end(detail: GoLiveEnded): void {
    this.#over = true;
    this.dispatchEvent(
      new CustomEvent<GoLiveEnded>("go-live-ended", { detail, bubbles: true, composed: true }),
    );
  }

  #show({ status, step = "checking", shutdown }: GoLiveView): void {
    this.#stopping = shutdown.goLive === true;
    this.#reach(status === "saved" ? "restarting" : step);
  }

  #reach(step: Step): void {
    if (step === this.step) return;
    this.finished = STEPS.slice(STEPS.indexOf(this.step), STEPS.indexOf(step));
    this.step = step;
    if (step === "restarting") this.#restartingSince = performance.now();
  }

  #announced(): string {
    if (this.longRestart)
      return `${progressWord(currentLocale(), "working")} ${t("go_live.restart_long")} ${t("go_live.restart_long_keep")}`;
    return this.finished
      .map((step) => `${progressWord(currentLocale(), "done")} ${t(`go_live.${step}_done`)}`)
      .join(". ");
  }

  override render() {
    return html`${goLiveSteps(STEPS.indexOf(this.step), this.longRestart)}
      <p role="status">${this.#announced()}</p>
      <p>${t(this.longRestart ? "go_live.restart_long_keep" : "go_live.keep_open")}</p>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-go-live-progress": GoLiveProgress;
  }
}
