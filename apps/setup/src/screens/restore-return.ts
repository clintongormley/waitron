import type { LitElement, ReactiveController } from "lit";
import type { WtMasterKeyInput } from "@waitron/ui";
import type { RecoveryBackupPreview } from "../api/client.js";
import type { SetupRecoveryCopy } from "./recovery-copy.js";

interface RestoreReturnOptions {
  masterKey: () => string;
  /** The key the page opened with, where another page filled it in; leaving asks nothing about it. */
  openedWith?: () => string | undefined;
  review: (copy: SetupRecoveryCopy) => void;
  /** Where the focus goes on the way back from the check page, in place of Review backup. */
  focusBack?: () => HTMLElement | null;
}

/**
 * A restore page's way to its check page and back, for a screen that draws `setup-recovery-copy`
 * and, while no backup is reviewed, its own fields with a `[data-test=review]` button. A request
 * that `arrive` sends to the check page is reviewed by itself.
 */
export class RestoreReturn implements ReactiveController {
  readonly #host: LitElement;
  readonly #options: RestoreReturnOptions;
  /** As `setup-recovery-copy` last announced: the check page shows in place of the fields while set. */
  preview?: RecoveryBackupPreview;
  reviewing = false;
  #returned = false;
  #arrived = false;
  #drawn?: RecoveryBackupPreview;

  constructor(host: LitElement, options: RestoreReturnOptions) {
    this.#host = host;
    this.#options = options;
    host.addController(this);
  }

  /** `arrive` asked for the check page, which has not been left since, nor anything edited. Stays
   * true when the review that started is refused. */
  get returned(): boolean {
    return this.#returned;
  }

  get copy(): SetupRecoveryCopy | null {
    return this.#host.shadowRoot!.querySelector<SetupRecoveryCopy>("setup-recovery-copy");
  }

  /** Call from `willUpdate` when a request arrives, its entries already taken. */
  arrive(toCheckPage: boolean): void {
    this.#arrived = true;
    this.#returned = toCheckPage;
  }

  edited(): void {
    this.#returned = false;
  }

  /** Takes `setup-recovery-copy`'s `recovery-preview`. */
  announced(event: CustomEvent<{ preview?: RecoveryBackupPreview; reviewing: boolean }>): void {
    event.stopPropagation();
    const { preview, reviewing } = event.detail;
    if (this.preview !== undefined && preview === undefined) this.#returned = false;
    this.preview = preview;
    this.reviewing = reviewing;
    this.#host.requestUpdate();
  }

  /** The field empties itself when the check page takes its place; the screen keeps the key. */
  emptiedByCheckPage(event: Event): boolean {
    return !(event.target as Element).isConnected && this.#host.isConnected;
  }

  /** Review's own refusal, left out where it repeats `shown`, the shell's beside it. */
  reviewRefusal(shown: string | null): string | null {
    const refusal = this.copy?.reviewRefusal;
    return refusal && refusal !== shown ? refusal : null;
  }

  #fillKey(): void {
    const masterKey = this.#options.masterKey();
    this.#host
      .shadowRoot!.querySelector<WtMasterKeyInput>("wt-master-key-input")
      ?.fill(masterKey, { openedWith: masterKey === this.#options.openedWith?.() });
  }

  hostUpdated(): void {
    const back = this.#drawn !== undefined && this.preview === undefined;
    const arrived = this.#arrived;
    this.#drawn = this.preview;
    this.#arrived = false;
    if (arrived || back) this.#fillKey();
    if (back) void this.#focusBack();
    if (arrived && this.#returned) void this.#reviewAgain();
  }

  async #focusBack(): Promise<void> {
    const review = this.#host.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("[data-test=review]");
    await review?.updateComplete;
    (this.#options.focusBack?.() ?? review)?.focus();
  }

  async #reviewAgain(): Promise<void> {
    const copy = this.copy;
    // The copy forgets a review started before it takes the screen's entries.
    await copy?.updateComplete;
    if (copy) this.#options.review(copy);
  }
}
