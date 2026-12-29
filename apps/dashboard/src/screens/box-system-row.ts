import { html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import { formMessage } from "@waitron/ui";
import type { WtDialog } from "@waitron/ui/src/components/wt-dialog.js";
import { formatAbsoluteDate } from "@waitron/shared";
import type { DashboardApi } from "../api/client.js";
import type { BoxHealth } from "../api/servers-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { restartWindow } from "./box-shutdown-actions.js";

type System = NonNullable<BoxHealth["system"]>;
type Press = "prepare" | "restart";

/** How long an accepted press is shown while the box still answers as before it: a read sent before
 * the press, or a step that failed again at once. */
const ACCEPTED_MS = 30_000;

const PREPARING_FAILED = new Map<string | null | undefined, StringKey>([
  ["fetch", "box_status.system.failed.fetch"],
  ["space", "box_status.system.failed.space"],
  ["chip", "box_status.system.failed.chip"],
  ["restart", "box_status.system.failed.restart"],
  ["not_running", "box_status.system.failed.restart"],
]);
const TRIAL_FAILED = new Map<string, StringKey>([
  ["docker", "box_status.system.undone.waitron"],
  ["container", "box_status.system.undone.waitron"],
  ["waitron", "box_status.system.undone.waitron"],
  ["network", "box_status.system.undone.network"],
  ["clock", "box_status.system.undone.clock"],
]);
/** Their own words speak of the network, or do not exist. */
const HOST_FAILED = new Set(["box_host.failed", "box_host.unavailable"]);

function preparingFailed(reason: System["reason"]): string {
  if (reason === "upgrade_pending") return codeMessage("box_system.upgrade_pending");
  if (reason === "busy") return codeMessage("box_host.busy");
  return t(PREPARING_FAILED.get(reason) ?? "box_status.system.failed.other");
}

function undone({ reason }: System): string {
  if (!reason) return t("box_status.system.undone_unknown");
  const words = t(TRIAL_FAILED.get(reason) ?? "box_status.system.undone.start");
  return fill("box_status.system.undone", { reason: words });
}

function wordsOf({ state, step, date }: System): [line: string, detail: string] {
  const day = formatAbsoluteDate(date, currentLocale()).replaceAll(" ", "\u00a0");
  const fixes = fill("box_status.system.fixes", { date: day });
  switch (state) {
    case "preparing":
      return [
        fill("box_status.system.preparing", { step: String(step ?? 1) }),
        t("box_status.system.selling"),
      ];
    case "checking":
      return [t("box_status.system.checking"), t("box_status.system.may_restart")];
    case "ready":
      return [t("box_status.system.ready"), fixes];
    case "restarting":
      return [t("box_status.system.updating"), t("box_status.restart.done")];
    case "updated":
      return [t("box_status.system.updated"), fixes];
    default:
      return [t("box_status.system.available"), fixes];
  }
}

/** The Box system row of Box status, its two presses and the window the second one asks in. */
export class BoxSystemUpdate implements ReactiveController {
  #system?: System;
  #busy: Press | null = null;
  #accepted: { press: Press; at: number; before: string } | null = null;
  #prepareError = "";
  #asking = false;
  #restartError = "";
  #nameNext = false;

  constructor(
    private readonly host: ReactiveControllerHost & {
      api: DashboardApi;
      renderRoot: HTMLElement | DocumentFragment;
    },
    private readonly restartAccepted: () => void,
  ) {
    host.addController(this);
  }

  read({ system }: BoxHealth): void {
    this.#system = system;
    const accepted = this.#accepted;
    if (
      accepted &&
      (JSON.stringify(system) !== accepted.before || Date.now() - accepted.at >= ACCEPTED_MS)
    )
      this.#accepted = null;
    if (system?.state !== "available" && system?.state !== "failed") this.#prepareError = "";
  }

  /** What the row draws: an accepted press before the box says so itself. */
  get shown(): System | undefined {
    if (!this.#system || !this.#accepted) return this.#system;
    const { date } = this.#system;
    return this.#accepted.press === "prepare"
      ? { state: "preparing", step: 1, date }
      : { state: "restarting", date };
  }

  get restarting(): boolean {
    return this.shown?.state === "restarting";
  }

  /** Meanwhile a restart or a shutdown could make a good update fail. */
  get checking(): boolean {
    return this.shown?.state === "checking";
  }

  #button(): HTMLElement | null {
    return this.host.renderRoot.querySelector("[data-test=system-action]");
  }

  hostUpdate(): void {
    this.#nameNext ||= this.#button()?.matches(":focus") ?? false;
  }

  hostUpdated(): void {
    if (!this.#nameNext) return;
    this.#nameNext = false;
    if (this.#button()) return;
    const root = this.host.renderRoot;
    // The window hands focus back in its own update, to a button that is no longer there.
    void root
      .querySelector<WtDialog>("[data-test=system-restart-dialog]")
      ?.updateComplete.then(() =>
        (
          root.querySelector<HTMLElement>("[data-test=row-system] .name") ??
          root.querySelector("h1")
        )?.focus(),
      );
  }

  async #press(press: Press): Promise<void> {
    if (this.#busy) return;
    this.#busy = press;
    this.#prepareError = this.#restartError = "";
    this.host.requestUpdate();
    try {
      await (press === "prepare"
        ? this.host.api.prepareBoxSystem()
        : this.host.api.restartBoxSystem());
      this.#accepted = { press, at: Date.now(), before: JSON.stringify(this.#system) };
      if (press === "restart") {
        this.#asking = false;
        this.#nameNext = true;
        this.restartAccepted();
      }
    } catch (error) {
      const code = codeOf(error);
      if (press === "restart") this.#restartError = codeMessage(HOST_FAILED.has(code) ? "" : code);
      else this.#prepareError = HOST_FAILED.has(code) ? preparingFailed(null) : codeMessage(code);
    } finally {
      this.#busy = null;
      this.host.api.liveData.refresh();
      this.host.requestUpdate();
    }
  }

  #ask(asking: boolean): void {
    this.#asking = asking;
    this.#restartError = "";
    this.host.requestUpdate();
  }

  row(stopped: boolean) {
    const system = this.shown;
    if (!system) return nothing;
    const { state, reason, wentBack } = system;
    const failed = state === "failed";
    const [line, detail] = wordsOf(system);
    const refused = this.#prepareError || (failed && !wentBack ? preparingFailed(reason) : "");
    const ready = state === "ready";
    return html`<ul class="rows">
      <li
        data-test="row-system"
        data-state=${failed ? "attention" : nothing}
        ?data-restarting=${state === "restarting"}
      >
        ${
          failed
            ? html`<span class="dot attention"
                ><span class="state-words">${t("box_status.state.attention")}</span></span
              >`
            : nothing
        }
        <div class="name" tabindex="-1">${t("box_status.system")}</div>
        <div class="words" role="status">
          ${
            wentBack
              ? html`${formMessage(undone(system))}
                  <p class="aside went-back">${t("box_status.system.went_back")}</p>`
              : nothing
          }
          <p class="line">${line}</p>
          <p class="detail">${detail}</p>
          ${refused ? formMessage(refused) : nothing}
        </div>
        <div class="actions">
          ${
            !stopped && (ready || failed || state === "available")
              ? html`<wt-button
                  variant="secondary"
                  data-test="system-action"
                  ?loading=${this.#busy === "prepare"}
                  @click=${() => (ready ? this.#ask(true) : void this.#press("prepare"))}
                  >${t(ready ? "box_status.system.restart" : "box_status.system.prepare")}</wt-button
                >`
              : nothing
          }
        </div>
      </li>
    </ul>`;
  }

  window() {
    return restartWindow({
      name: "system-restart",
      open: this.#asking,
      busy: this.#busy === "restart",
      error: this.#restartError,
      question: t("box_status.system.question"),
      what: t("box_status.system.what"),
      confirm: t("box_status.system.restart"),
      stop: () => this.#ask(false),
      go: () => void this.#press("restart"),
    });
  }
}
