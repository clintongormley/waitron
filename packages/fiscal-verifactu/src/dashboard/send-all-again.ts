import { css, html, nothing, type LitElement, type ReactiveController } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import {
  codeOf,
  readFailure,
  signInInPlace,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import type { FilingCaseView, FilingOverviewAnswer } from "../filing-overview-types.js";
import { putRightFor } from "../put-right.js";
import type { FiscalFilingClient } from "./fiscal-filing-client.js";
import { aeatWords } from "./filing-evidence-view.js";
import { count } from "./filing-progress.js";
import { CARRIED_CASE, CASE_CHANGED, refusalSentence } from "./put-right-words.js";
import { resendOf } from "./resend-section.js";
import { t, type AeatCertificateKey } from "./strings.js";

/** The changes to a case that mean its invoice has already gone again. */
const ALREADY_SENT: ReadonlySet<string> = new Set([
  "fiscal.record_already_corrected",
  "filing_case.already_resolved",
  "filing_case.action_mismatch",
]);

export const sendAllAgainStyles = css`
  .same-code-card {
    display: block;
    margin-block-end: var(--wt-space-4);
  }
  .same-code {
    display: grid;
    gap: var(--wt-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .same-code > li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-2) var(--wt-space-4);
  }
  .same-code > li > div {
    min-width: 0;
  }
  .same-code wt-button {
    flex: none;
  }
  .same-code > li + li {
    padding-block-start: var(--wt-space-3);
    border-block-start: 1px solid var(--wt-color-border);
  }
  @media (max-width: 48rem) {
    .same-code > li {
      flex-direction: column;
      align-items: start;
    }
  }
  .send-again::part(dialog) {
    width: var(--wt-modal-compact-width);
    box-sizing: border-box;
  }
  .again,
  .turns {
    display: grid;
    gap: var(--wt-space-3);
  }
  .turns > p {
    grid-area: 1 / 1;
  }
  .turns > .away {
    visibility: hidden;
  }
  .announced {
    ${visuallyHiddenStyles}
  }
`;

interface AgainPage extends LitElement {
  client: FiscalFilingClient;
  permissionContinuation?: DashboardPermissionContinuation;
}

/** What a window carries across a sign-in that draws the page anew. */
interface CarriedCode {
  code: number;
  /** Invoices this window sent, and those plus the ones somebody else had already sent. */
  went: number;
  done: number;
}

interface AgainWindow extends CarriedCode {
  /** Newest first, as the box lists them. */
  cases: readonly FilingCaseView[];
  step: "counting" | "unread" | "ready" | "sending";
  /** Of this press: how many it covers, and how many it has been through. */
  total: number;
  prepared: number;
  error: string;
  refusedWith: string;
  /** The action key of each invoice. */
  keys: Map<string, string>;
}

const again = (cases: number): string =>
  cases === 1
    ? t("fiscal_filing.put_right.resend.send")
    : t("fiscal_filing.again.send", { count: count(cases) });
/** The wording for one invoice, or for several. */
const worded = (key: "ask" | "said" | "same" | "may" | "done", n: number, code = 0): string =>
  t(`fiscal_filing.again.${key}${n === 1 ? "_one" : ""}`, { count: count(n), code });

/** The lines above the case list that send every invoice refused with one AEAT code again, and the
 * window they open. Each invoice is a request of its own, so stopping part-way loses nothing. */
export class SendAllAgain implements ReactiveController {
  /** Every open case, or null until all of them have been read. */
  #cases: readonly FilingCaseView[] | null = null;
  readonly #sent = new Map<number, number>();
  /** The closing line for a screen reader, filled once the window has closed: while the window
   * covers the page, a change behind it is not spoken. */
  #spoken = "";
  #window?: AgainWindow;
  #opener?: HTMLElement;
  #open = false;
  #signingIn = false;
  #carried?: CarriedCode;

  constructor(
    private readonly host: AgainPage,
    private readonly page: {
      read(): Promise<void>;
      needsAdmin(refusal: string): boolean;
      say(changed: AeatCertificateKey | null): void;
    },
  ) {
    host.addController(this);
  }

  hostDisconnected(): void {
    this.#open = false;
  }

  get sending(): boolean {
    return this.#open && this.#window?.step === "sending";
  }

  resume(carried: object | undefined): void {
    if (carried && "code" in carried) this.#carried = carried as CarriedCode;
  }

  forgetSent(): void {
    this.#sent.clear();
    this.#spoken = "";
  }

  /** Takes the page's answer, first reading every case when it lists only the newest. */
  async take(overview: FilingOverviewAnswer, current: () => boolean): Promise<void> {
    try {
      const { cases } =
        overview.totalCases > overview.cases.length
          ? await this.host.client.read({ all: true }, true)
          : overview;
      if (!current()) return;
      this.#cases = cases;
    } catch (error) {
      if (current()) this.#cases = null;
      throw error;
    }
    for (const code of this.#groups().keys()) this.#sent.delete(code);
    const carried = this.#carried;
    this.#carried = undefined;
    if (carried) this.#counted(this.#show(carried));
    this.host.requestUpdate();
  }

  #groups(): Map<number, FilingCaseView[]> {
    const groups = new Map<number, FilingCaseView[]>();
    for (const row of this.#cases ?? []) {
      if (putRightFor(row).kind !== "resend") continue;
      const code = row.evidence.codigo!;
      const group = groups.get(code);
      if (group) group.push(row);
      else groups.set(code, [row]);
    }
    return groups;
  }

  #show(carried: CarriedCode, opener?: EventTarget | null): AgainWindow {
    this.#open = true;
    this.#opener = opener as HTMLElement | undefined;
    this.page.say(null);
    this.#spoken = "";
    return (this.#window = {
      ...carried,
      cases: this.#groups().get(carried.code) ?? [],
      step: "counting",
      total: 0,
      prepared: 0,
      error: "",
      refusedWith: "",
      keys: new Map(),
    });
  }

  async #count(window: AgainWindow): Promise<void> {
    window.step = "counting";
    window.error = "";
    this.host.requestUpdate();
    try {
      const { cases } = await this.host.client.read({ all: true });
      if (!this.#showing(window)) return;
      this.#cases = cases;
      this.#counted(window);
    } catch (error) {
      window.step = "unread";
      window.error = readFailure(error, t("fiscal_filing.load_error")).message;
    }
    this.host.requestUpdate();
  }

  #counted(window: AgainWindow): void {
    window.step = "ready";
    const cases = this.#groups().get(window.code);
    if (cases) window.cases = cases;
    else this.#finish(window, 0);
  }

  #showing(window: AgainWindow): boolean {
    return this.#open && this.#window === window;
  }

  async #send(window: AgainWindow): Promise<void> {
    if (window.step === "unread") return this.#count(window);
    if (window.step !== "ready") return;
    const left = [...window.cases];
    Object.assign(window, { step: "sending", error: "", refusedWith: "", prepared: 0 });
    window.total = left.length;
    let went = 0;
    let done = 0;
    let refused: unknown;
    while (left.length > 0) {
      this.host.requestUpdate();
      const oldest = left.at(-1)!;
      try {
        // Pressed again after a lost answer, the same key gets the saved one.
        const actionKey = window.keys.get(oldest.registroId) ?? crypto.randomUUID();
        window.keys.set(oldest.registroId, actionKey);
        await this.host.client.putRight(resendOf(oldest, actionKey));
        went += 1;
        done += 1;
      } catch (error) {
        const code = codeOf(error);
        if (ALREADY_SENT.has(code)) done += 1;
        else if (!CASE_CHANGED.has(code)) refused = error;
      }
      if (!this.#showing(window)) return;
      if (refused !== undefined) break;
      left.pop();
      window.prepared += 1;
    }
    window.step = "ready";
    window.went += went;
    window.done += done;
    const gone = new Set(window.cases.slice(left.length).map((row) => row.registroId));
    this.#cases = this.#cases?.filter((row) => !gone.has(row.registroId)) ?? null;
    if (left.length === 0) return this.#finish(window, went);
    window.cases = left;
    const code = (window.refusedWith = codeOf(refused));
    const reason = (refused as { params?: { reason?: unknown } } | null)?.params?.reason;
    window.error =
      done === 0
        ? refusalSentence(code, reason)
        : t(`fiscal_filing.again.left${left.length === 1 ? "_one" : ""}`, {
            left: count(left.length),
            total: count(window.total),
          });
    this.host.requestUpdate();
    void this.page.read();
  }

  /** Nothing is left to send: `went` is how many the last press sent. */
  #finish(window: AgainWindow, went: number): void {
    if (window.went > 0) this.#sent.set(window.code, window.done);
    if (went === 0) this.page.say("fiscal_filing.again.gone");
    this.#open = false;
    this.#opener = undefined;
    this.host.requestUpdate();
    void this.page.read();
  }

  async #signIn(window: AgainWindow): Promise<void> {
    const continuation = this.host.permissionContinuation!;
    if (this.#signingIn) return;
    this.#signingIn = true;
    this.host.requestUpdate();
    const { code, went, done } = window;
    const outcome = await signInInPlace(
      continuation,
      "fiscal.remedy",
      "permission_sign_in.filing",
      {
        key: CARRIED_CASE,
        value: { code, went, done } satisfies CarriedCode,
      },
    );
    // Still on the page: no later page may reopen this window from the hand-over.
    if (this.host.isConnected) continuation.takeHandOver(CARRIED_CASE);
    if (outcome === "signed-in") window.refusedWith = window.error = "";
    this.#signingIn = false;
    this.host.requestUpdate();
  }

  lines() {
    const lines = [
      ...[...this.#groups()].map(([code, cases]) => ({ code, n: cases.length, newest: cases[0] })),
      ...[...this.#sent].map(([code, n]) => ({ code, n, newest: undefined })),
    ]
      .filter(({ n, newest }) => n > 1 || newest === undefined)
      .sort((a, b) => b.n - a.n || a.code - b.code);
    return html`<p class="announced" role="status">${this.#spoken}</p>
      ${lines.length === 0 ? nothing : this.#card(lines)}`;
  }

  #card(lines: readonly { code: number; n: number; newest?: FilingCaseView }[]) {
    return html`<wt-card class="same-code-card" data-test="same-code"
      ><ul class="same-code">
        ${repeat(
          lines,
          ({ code, newest }) => `${code} ${newest === undefined}`,
          ({ code, n, newest }) =>
            newest === undefined
              ? html`<li><div>${worded("done", n)}</div></li>`
              : html`<li>
                  <div>
                    <strong>${t("fiscal_filing.again.line", { count: count(n), code })}</strong>
                    <p class="muted">${said(newest)}</p>
                  </div>
                  <wt-button
                    variant="secondary"
                    data-code=${code}
                    aria-label=${`${again(n)}, ${t("fiscal_filing.column.code")} ${code}`}
                    @click=${(event: Event) => void this.#count(this.#show({ code, went: 0, done: 0 }, event.currentTarget))}
                    >${again(n)}</wt-button
                  >
                </li>`,
        )}
      </ul></wt-card
    >`;
  }

  window() {
    const window = this.#window;
    if (window === undefined) return nothing;
    const { code, cases, step, total, prepared } = window;
    const n = cases.length;
    const sending = step === "sending";
    const words = cases[0] ? said(cases[0]) : null;
    const admin = this.page.needsAdmin(window.refusedWith);
    const preparing = (done: number) =>
      t("fiscal_filing.again.preparing", { done: count(done), total: count(total) });
    return html`<wt-dialog
      class="send-again"
      data-test="send-again"
      heading=${worded("ask", n)}
      .open=${this.#open}
      .opener=${this.#opener ?? null}
      .dismissible=${!sending}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#close();
      }}
    >
      <div class="again">
        <p>${worded("said", n, code)}${words === null ? "." : html`:<br />${words}`}</p>
        <p>${worded("same", n)}</p>
        <div class="turns">
          <p class=${sending ? "away" : ""}>${worded("may", n)}</p>
          <p aria-hidden="true" data-test="preparing">${sending ? preparing(prepared) : nothing}</p>
        </div>
        <p class="announced" role="status">${sending ? preparing(0) : nothing}</p>
      </div>
      <wt-form-actions slot="footer" .error=${window.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="again-stop"
          ?disabled=${sending}
          @click=${() => {
            this.#open = false;
            this.host.requestUpdate();
          }}
          >${t("fiscal_filing.put_right.stop")}</wt-button
        >
        <wt-button
          variant="primary"
          data-test="again-send"
          ?loading=${sending || step === "counting" || this.#signingIn}
          @click=${() => void (admin ? this.#signIn(window) : this.#send(window))}
          >${admin ? t("fiscal_filing.put_right.sign_in") : again(n)}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  #close(): void {
    this.#open = false;
    const sent = this.#sent.get(this.#window!.code);
    if (sent !== undefined) this.#spoken = worded("done", sent);
    this.host.requestUpdate();
    // After Stop, focus goes back to the button that opened the window; with no such button, or once
    // nothing is left to send, to the heading.
    if (!this.#opener?.isConnected)
      focusAsHeading(this.host.shadowRoot!.querySelector<HTMLElement>("[data-test=cases] h2")!);
  }
}

function said(newest: FilingCaseView) {
  return aeatWords(newest.submission?.mensajeError ?? newest.evidence.mensaje);
}
