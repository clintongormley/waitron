import {
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
  css,
  html,
  nothing,
} from "lit";
import { formatBytes } from "@waitron/shared";
import { visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-file-input.js";
import { type UploadedBackup, assertBackupFile } from "../api/backup-upload.js";
import { recoveryTransportWords } from "../restore-refusal.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, format, t } from "../i18n/t.js";

/** The box's side of an upload. */
export interface BackupUploads {
  held(): Promise<UploadedBackup | null>;
  send(file: File, onSent: (bytes: number) => void, signal: AbortSignal): Promise<UploadedBackup>;
}

const REFUSAL_WORDS: Record<string, StringKey> = {
  "restore.upload_too_large": "restore.upload.too_large",
  "restore.upload_not_backup": "restore.upload.not_backup",
  "restore.upload_no_space": "restore.upload.no_space",
  "restore.upload_in_progress": "restore.upload.in_progress",
  "restore.connection_interrupted": "shell.restore.connection_interrupted",
  ...recoveryTransportWords,
  "setup.attempt_conflict": "shell.setup_conflict",
  "setup.attempt_uncertain": "shell.restore.first_setup_held",
  "setup.start_again_incomplete": "shell.restore.first_setup_held",
};

/** A number and its unit stay on one line. */
const amount = (bytes: number) => formatBytes(bytes, currentLocale()).replace(/\s/g, " ");

const sendingWords = (sent: number, total: number) =>
  format("restore.upload.sending", { sent: amount(sent), total: amount(total) });

export const backupUploadStyles = css`
  .upload-status {
    ${visuallyHiddenStyles}
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
`;

interface BackupUploadHost extends ReactiveControllerHost, EventTarget {
  readonly isConnected: boolean;
  uploads?: BackupUploads;
}

/**
 * The one file a box in setup takes from the browser: which one it holds, and sending it another.
 * `held` is told each time that answer changes, `arrived` when it is because this page sent it.
 * The host fires `backup-sending` with whether a chosen file is being checked or sent.
 */
export class BackupUpload implements ReactiveController {
  readonly #host: BackupUploadHost;
  readonly #held: (from: "arrived" | "first-read" | "read") => void;
  file: UploadedBackup | null = null;
  /** The last read of which file the box holds was refused. */
  readFailure?: "unreachable" | "failed";
  #sending?: { stop: AbortController; sent: number; total: number; checked: boolean };
  #refusal?: unknown;
  /** Moves on with each read, each arrival and the host leaving the page: an older answer is
   * dropped. */
  #latest = 0;
  /** No answer has yet had the first read's say in what is chosen. */
  #firstDue = false;
  /** The last send ended with the file on the box. */
  #ended = false;

  constructor(host: BackupUploadHost, held: (from: "arrived" | "first-read" | "read") => void) {
    this.#host = host;
    this.#held = held;
    host.addController(this);
  }

  hostDisconnected(): void {
    this.#latest += 1;
    this.#stop();
  }

  /** Never rejects; undefined where the page offers no upload. An answer is dropped once `signal`
   * aborts, another read starts or a file sent since has arrived. */
  read(first: boolean, signal: AbortSignal): Promise<void> | undefined {
    const { uploads } = this.#host;
    return uploads && this.#read(uploads, first, signal);
  }

  async #read(uploads: BackupUploads, first: boolean, signal: AbortSignal): Promise<void> {
    const read = ++this.#latest;
    this.#firstDue ||= first;
    let answer: UploadedBackup | null | undefined;
    let unreachable = false;
    try {
      answer = await uploads.held();
    } catch (error) {
      unreachable = error instanceof TypeError;
    }
    if (signal.aborted || read !== this.#latest) return;
    const from = this.#firstDue ? "first-read" : "read";
    this.#firstDue = false;
    this.readFailure = answer !== undefined ? undefined : unreachable ? "unreachable" : "failed";
    if (answer !== undefined) {
      this.file = answer;
      this.#held(from);
    }
    this.#host.requestUpdate();
  }

  /** The person did something else with the list. */
  dropRefusal(): void {
    this.#refusal = undefined;
    this.#host.requestUpdate();
  }

  async #send(file: File): Promise<void> {
    const { uploads } = this.#host;
    if (!uploads || !this.#host.isConnected || this.#sending !== undefined) return;
    const sending = { stop: new AbortController(), sent: 0, total: file.size, checked: false };
    const { signal } = sending.stop;
    this.#refusal = undefined;
    this.#ended = false;
    this.#sending = sending;
    this.#announce();
    try {
      await assertBackupFile(file);
      if (signal.aborted) return;
      sending.checked = true;
      this.#host.requestUpdate();
      const arrived = await uploads.send(
        file,
        (sent) => {
          sending.sent = sent;
          this.#host.requestUpdate();
        },
        signal,
      );
      if (signal.aborted) return;
      this.file = arrived;
      this.readFailure = undefined;
      this.#latest += 1;
      this.#firstDue = false;
      this.#ended = true;
      this.#held("arrived");
    } catch (error) {
      if (!signal.aborted) this.#refusal = error;
    } finally {
      if (this.#sending === sending) this.#stop();
      this.#host.requestUpdate();
    }
  }

  #stop(): void {
    const sending = this.#sending;
    if (sending === undefined) return;
    this.#sending = undefined;
    sending.stop.abort();
    this.#announce();
  }

  #announce(): void {
    this.#host.requestUpdate();
    this.#host.dispatchEvent(
      new CustomEvent("backup-sending", { detail: this.#sending !== undefined }),
    );
  }

  #refusalText(): string {
    const code = (this.#refusal as { code?: unknown } | null)?.code;
    const key = typeof code === "string" ? REFUSAL_WORDS[code] : undefined;
    return t(key ?? "restore.drive.list_failed");
  }

  /** The refusal or the amounts, for under the list. */
  lines(): TemplateResult | typeof nothing {
    if (this.#host.uploads === undefined) return nothing;
    const sending = this.#sending;
    // Heard once when the send starts, so never for a file refused before it, and once at the end;
    // the line with the amounts is not announced.
    const status =
      sending !== undefined
        ? sending.checked
          ? sendingWords(0, sending.total)
          : ""
        : this.#ended
          ? t("restore.upload.uploaded")
          : "";
    return html`<p class="upload-status" role="status" data-test="upload-status">${status}</p>
      ${
        this.#refusal === undefined
          ? nothing
          : html`<p class="error" role="alert" data-test="upload-refusal">
              ${this.#refusalText()}
            </p>`
      }
      ${
        sending === undefined
          ? nothing
          : html`<p data-test="sending">${sendingWords(sending.sent, sending.total)}</p>`
      }`;
  }

  /** One button for both, so a person who pressed it keeps their focus on it. */
  button(disabled: boolean): TemplateResult | typeof nothing {
    if (this.#host.uploads === undefined) return nothing;
    const sending = this.#sending !== undefined;
    return html`<wt-file-input
      trigger
      name="backup-file"
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ files: File[] }>) => {
        event.stopPropagation();
        const file = event.detail.files[0];
        if (file !== undefined) void this.#send(file);
      }}
    >
      <wt-button
        slot="trigger"
        variant="secondary"
        data-test="upload"
        ?disabled=${disabled}
        @click=${(event: Event) => {
          if (this.#sending === undefined) return;
          event.stopPropagation();
          this.#stop();
        }}
        >${t(sending ? "restore.wait.cancel" : "restore.upload.action")}</wt-button
      >
    </wt-file-input>`;
  }
}
