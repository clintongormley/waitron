import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import { formMessage, saveFile } from "@waitron/ui";
import type { WtRowActions } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-notice.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-selecting-header.js";
import type { DashboardApi } from "../api/client.js";
import type { FoundVisitDto, LeftOutDto } from "../api/orders-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { countOf } from "../widgets/count-text.js";

/** What the box takes in one request. */
const mostCopied = 500;

/** A visit's row can be for another person after another search. */
const keyOf = ({ id, person }: FoundVisitDto) => JSON.stringify([id, person?.name, person?.detail]);

/** The visits ticked for one ZIP of a person's data. They stay ticked while other visits are looked
 * for, as one person can be there under a phone number and under a company's name. */
export class CustomerCopy implements ReactiveController {
  static readonly styles = css`
    .heading {
      container-type: inline-size;
    }
    /* Straight above the rows' own ⋮, which has its cell's padding and border at its end. The
       table changes to phone rows at the same width of its own. */
    @container (width > 48rem) {
      .heading > wt-row-actions {
        margin-inline-end: calc(var(--wt-space-3) + var(--wt-field-line-width));
      }
    }
    .refusal {
      display: grid;
      justify-items: start;
      gap: var(--wt-space-3);
      margin-block-end: var(--wt-space-3);
      --wt-form-message-margin: 0;
    }
    .left-out {
      display: block;
      overflow-wrap: anywhere;
    }
    .left-out:not(:empty) {
      margin-block-end: var(--wt-space-3);
    }
  `;

  selecting = false;
  /** By visit and person. */
  #ticked = new Map<string, FoundVisitDto>();
  #downloading = false;
  #refused?: string;
  #leftOut: LeftOutDto | null = null;
  /** Raised by whatever makes a file on its way unwanted. */
  #run = 0;

  constructor(
    private readonly host: ReactiveControllerHost & { readonly renderRoot: ParentNode },
    private readonly api: () => Pick<DashboardApi, "downloadCustomerCopy">,
  ) {
    host.addController(this);
  }

  /** The visits of `found` ticked for the person their row is for now. */
  selected(found: readonly FoundVisitDto[]): string[] {
    return found.flatMap((row) => (this.#ticked.has(keyOf(row)) ? row.id : []));
  }

  hostDisconnected(): void {
    this.#stop();
  }

  /** Of the visits in `found`, `selected` are ticked. */
  tick(selected: readonly string[], found: readonly FoundVisitDto[]): void {
    const chosen = new Set(selected);
    for (const row of found)
      if (chosen.has(row.id)) this.#ticked.set(keyOf(row), row);
      else this.#ticked.delete(keyOf(row));
    this.#drop();
    this.host.requestUpdate();
  }

  #drop(): void {
    this.#run += 1;
    this.#downloading = false;
    this.#refused = undefined;
  }

  #stop(): void {
    this.#drop();
    this.#leftOut = null;
    this.#ticked = new Map();
    this.selecting = false;
    this.host.requestUpdate();
  }

  async #start(): Promise<void> {
    this.selecting = true;
    this.host.requestUpdate();
    await this.host.updateComplete;
    this.host.renderRoot.querySelector("wt-input")?.focus();
  }

  async #cancel(): Promise<void> {
    this.#stop();
    await this.host.updateComplete;
    this.host.renderRoot.querySelector<WtRowActions>(".heading > wt-row-actions")?.focus();
  }

  async #download(): Promise<void> {
    if (this.#downloading) return;
    if (divertToPhone()) return;
    const run = ++this.#run;
    this.#downloading = true;
    this.#refused = undefined;
    this.#leftOut = null;
    this.host.requestUpdate();
    try {
      const file = await this.api().downloadCustomerCopy([...this.#ticked.values()]);
      if (run !== this.#run) return;
      saveFile(file.blob, file.fileName ?? "customer-data.zip");
      this.#leftOut = file.leftOut;
    } catch (error) {
      if (run !== this.#run) return;
      this.#refused = codeOf(error);
    }
    this.#downloading = false;
    this.host.requestUpdate();
  }

  menu() {
    return html`<wt-row-actions label=${t("action.more_actions")}>
      <wt-button icon="menu-download" @click=${() => void this.#start()}
        >${t("find.copy_data")}</wt-button
      >
    </wt-row-actions>`;
  }

  bar() {
    const count = this.#ticked.size;
    return html`<wt-selecting-header
        layout="dashboard"
        .open=${this.selecting}
        .label=${countOf("find.selected", count)}
        .countWidthLabel=${countOf("find.selected", Math.max(2, count))}
        .cancelLabel=${t("action.cancel")}
        .actions=${[
          {
            id: "download",
            label: t("find.download_zip"),
            disabled: count === 0 || count > mostCopied,
            loading: this.#downloading,
          },
        ]}
        @wt-selecting-cancel=${() => void this.#cancel()}
        @wt-selecting-action=${() => void this.#download()}
      ></wt-selecting-header
      >${this.#refusal()}${this.#leftOutNotice()}`;
  }

  /** Empty while the bar is open and nothing was left out: a screen reader often does not read words
   * that come together with their status line. */
  #leftOutNotice() {
    if (!this.selecting) return nothing;
    return html`<wt-notice class="left-out" duration="0"
      >${this.#leftOut === null ? nothing : this.#leftOutWords(this.#leftOut)}</wt-notice
    >`;
  }

  #leftOutWords({ details, count }: LeftOutDto): string {
    const more = count - details.length;
    const words = [
      details.join(", "),
      ...(more > 0 ? [fill("business_day.conflicts_more", { count: String(more) })] : []),
    ];
    return fill("find.copy_left_out", { details: words.join(" ") });
  }

  #refusal() {
    if (this.#ticked.size > mostCopied)
      return html`<div class="refusal">${formMessage(t("find.copy_too_many"))}</div>`;
    const code = this.#refused;
    if (code === undefined) return nothing;
    const lostRight = code === "authorization.not_permitted";
    return html`<div class="refusal">
      ${formMessage(
        lostRight
          ? t("invoice_customer.not_permitted")
          : code === "node.read_only"
            ? t("invoice_customer.read_only")
            : codeMessage(code),
      )}
      ${
        lostRight
          ? html`<wt-button
              data-test="admin-sign-in"
              @click=${(event: Event) =>
                event.currentTarget!.dispatchEvent(
                  new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
                )}
              >${t("staff.sign_in_as_admin")}</wt-button
            >`
          : nothing
      }
    </div>`;
  }
}
