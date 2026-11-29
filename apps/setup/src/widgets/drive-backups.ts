import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { baseStyles, uniqueId } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import type { DriveBackupFile, DriveBackupList, DriveFileChoice } from "../api/client.js";
import { errorStyles } from "../form-styles.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, localTime, t } from "../i18n/t.js";

export interface DriveFileChange {
  file: DriveFileChoice | undefined;
  /** The list chose the newest file itself, on its first read, because nothing was chosen. */
  automatic: boolean;
}

const REFUSAL_WORDS: Record<string, StringKey> = {
  "box_host.busy": "restore.drive.busy",
  "box_host.unavailable": "restore.drive.unavailable",
  "box_host.failed": "restore.drive.failed",
  "setup.not_ready": "restore.drive.list_failed",
  "setup.drive_list_failed": "restore.drive.list_failed",
  "setup.owner_required": "shell.setup_not_accepted",
};

// A real name is two ids long (`backup-keys.ts`); its start dates it and its end tells copies apart.
const NAME_START = 34;
const NAME_END = 15;

function shortName(name: string): string {
  return name.length <= NAME_START + NAME_END + 3
    ? name
    : `${name.slice(0, NAME_START)}…${name.slice(-NAME_END)}`;
}

function sizeText(bytes: number): string {
  const gigabytes = bytes >= 1e9;
  return new Intl.NumberFormat(currentLocale(), {
    style: "unit",
    unit: gigabytes ? "gigabyte" : "megabyte",
    minimumFractionDigits: gigabytes ? 1 : 0,
    maximumFractionDigits: gigabytes ? 1 : 0,
  }).format(gigabytes ? bytes / 1e9 : bytes / 1e6);
}

/** Two choices name the same file when their drive and path match; none matches only none. */
export const sameDriveFile = (
  a: DriveFileChoice | undefined,
  b: DriveFileChoice | undefined,
): boolean =>
  a === undefined || b === undefined ? a === b : a.drive === b.drive && a.path === b.path;

/**
 * The backup files on the USB drives the box reads, newest first as the box sends them, to choose
 * one from. Reads `list()` once when it first draws and again on Look again; says each choice in a
 * `drive-file-change`. The page owns the choice: it sets `file` from the event.
 */
@customElement("setup-drive-backups")
export class SetupDriveBackups extends LitElement {
  static override styles = [
    baseStyles,
    errorStyles,
    css`
      :host {
        display: block;
      }
      fieldset {
        margin: 0;
        padding: 0;
        border: 0;
        min-inline-size: 0;
      }
      fieldset:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      legend {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        padding: 0;
        margin-bottom: var(--wt-space-1);
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
      }
      .required {
        color: var(--wt-color-danger);
      }
      ul {
        list-style: none;
        margin: 0 0 var(--wt-space-2);
        padding: 0;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      fieldset[aria-invalid="true"] ul {
        border-color: var(--wt-color-danger);
      }
      li + li {
        border-top: 1px solid var(--wt-color-border);
      }
      label {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        column-gap: var(--wt-space-3);
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-3);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text);
        cursor: pointer;
      }
      input {
        margin: 0;
        accent-color: var(--wt-color-primary);
      }
      .name {
        flex: 1 1 0;
        min-width: 0;
        font-family: var(--wt-font-family-mono);
        overflow-wrap: anywhere;
      }
      .when,
      .size {
        color: var(--wt-color-text-muted);
      }
      p {
        margin: 0 0 var(--wt-space-2);
      }
      .looking {
        color: var(--wt-color-text-muted);
      }
      .error {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];

  /** Reads the drives; the switch passes a call wrapped in its sign-in step. */
  @property({ attribute: false }) list?: () => Promise<DriveBackupList>;
  @property({ attribute: false }) file?: DriveFileChoice;
  /** The emergency switch: nothing found asks for the drive in "this spare". */
  @property({ type: Boolean }) spare = false;
  @property({ type: Boolean }) required = false;
  /** The page's sentence for this field: a missing choice, or a refusal that names it. */
  @property() error = "";
  /** The page's own words for a refused read it knows, such as its sign-in's; others fall back. */
  @property({ attribute: false }) refusalWords?: (error: unknown) => string | undefined;

  @state() private files?: DriveBackupFile[];
  @state() private looking = false;
  @state() private refusal?: unknown;
  /** Look again found the chosen file gone. */
  @state() private dropped = false;

  #read = 0;
  readonly #errorId = uniqueId("drive-file-error");

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  /** Focuses the chosen file's row, else the first row, else the list itself. */
  override focus(options?: FocusOptions): void {
    const root = this.renderRoot;
    (
      root.querySelector<HTMLElement>("input:checked") ??
      root.querySelector<HTMLElement>("input") ??
      root.querySelector<HTMLElement>("fieldset")
    )?.focus(options);
  }

  protected override firstUpdated(): void {
    void this.#look(true);
  }

  async #look(first: boolean): Promise<void> {
    const read = ++this.#read;
    this.looking = true;
    try {
      const answer = await this.list!();
      if (read !== this.#read) return;
      this.files = answer.files;
      this.refusal = undefined;
      if (first) {
        const newest = answer.files[0];
        if (this.file === undefined && newest !== undefined)
          this.#choose({ drive: newest.drive, path: newest.path }, true);
      } else if (
        this.file !== undefined &&
        !answer.files.some((f) => sameDriveFile(this.file, f))
      ) {
        this.#choose(undefined, false);
        this.dropped = true;
      }
    } catch (error) {
      if (read !== this.#read) return;
      this.refusal = error;
    } finally {
      if (read === this.#read) this.looking = false;
    }
  }

  #choose(file: DriveFileChoice | undefined, automatic: boolean): void {
    this.dropped = false;
    this.dispatchEvent(
      new CustomEvent<DriveFileChange>("drive-file-change", {
        detail: { file, automatic },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #refusalText(): string {
    const page = this.refusalWords?.(this.refusal);
    if (page !== undefined) return page;
    const code = (this.refusal as { code?: unknown } | null)?.code;
    const key = typeof code === "string" ? REFUSAL_WORDS[code] : undefined;
    return t(key ?? "restore.drive.list_failed");
  }

  #row(file: DriveBackupFile): TemplateResult {
    const name = file.path.split("/").at(-1)!;
    const when = localTime(file.takenAt) ?? file.takenAt;
    const size = sizeText(file.size);
    return html`<li>
      <label data-test="drive-file" title=${name}>
        <input
          type="radio"
          name="drive-file"
          aria-label=${`${name}, ${when}, ${size}`}
          ?required=${this.required}
          .checked=${live(sameDriveFile(this.file, file))}
          @change=${() => this.#choose({ drive: file.drive, path: file.path }, false)}
        />
        <span class="name">${shortName(name)}</span>
        <time class="when" datetime=${file.takenAt}>${when}</time>
        <span class="size" data-test="size">${size}</span>
      </label>
    </li>`;
  }

  override render(): TemplateResult {
    const error = this.error || (this.dropped ? t("restore.backup_file_missing") : "");
    const files = this.files ?? [];
    return html`<fieldset
      tabindex="-1"
      aria-invalid=${error === "" ? "false" : "true"}
      aria-describedby=${error === "" ? nothing : this.#errorId}
    >
      <legend data-test="label">
        <span>${t("restore.backup_file")}</span>${
          this.required
            ? html`<span class="required" data-required aria-hidden="true">*</span>`
            : nothing
        }<slot name="help"></slot>
      </legend>
      ${
        files.length === 0
          ? nothing
          : html`<ul>
              ${files.map((file) => this.#row(file))}
            </ul>`
      }
      ${
        this.looking
          ? html`<p class="looking" role="status" data-test="looking">
              ${t("restore.drive.looking")}
            </p>`
          : this.refusal !== undefined
            ? html`<p class="error" role="alert" data-test="refusal">${this.#refusalText()}</p>`
            : files.length === 0
              ? html`<p data-test="none-found">
                  ${t(this.spare ? "restore.drive.none_found_spare" : "restore.drive.none_found")}
                </p>`
              : nothing
      }
      ${error === "" ? nothing : html`<p class="error" id=${this.#errorId} data-test="error">${error}</p>`}
      <wt-button
        variant="secondary"
        size="sm"
        data-test="look-again"
        ?disabled=${this.looking}
        @click=${() => {
          if (!this.looking) void this.#look(false);
        }}
        >${t("restore.drive.look_again")}</wt-button
      >
    </fieldset>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-drive-backups": SetupDriveBackups;
  }
}
