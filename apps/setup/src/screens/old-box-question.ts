import { css, html, nothing, type TemplateResult } from "lit";
import { shortNodeId } from "@waitron/shared";
import type { RecoveryBackupPreview, RecoveryRestoreCredentials } from "../api/client.js";
import { tickGroup } from "@waitron/ui";
import { format, localTime, t } from "../i18n/t.js";
import { redLine, redLineStyles } from "./red-line.js";

/** The error line when the question is shown and not yet answered, in the wizard's language. */
export function oldBoxProblem(): string {
  return t("old_box.problem");
}

/**
 * The look of the restore page's confirmation part, the "Before you restore" heading and the
 * old-box question; a screen adds it beside `tickListStyles`. A heading focused from code is not
 * a control, so it shows no ring however focus reached it.
 */
export const oldBoxStyles = css`
  ${redLineStyles}
  .confirm-heading {
    margin: var(--wt-space-5) 0 var(--wt-space-2);
    font-size: var(--wt-font-size-lg);
  }
  .confirm-heading[tabindex="-1"]:focus {
    outline: none;
  }
  .confirm-heading.before-restore {
    margin-block-start: var(--wt-space-6);
  }
  .old-box-question {
    margin-block-end: var(--wt-space-5);
    scroll-margin-block-start: var(--wt-space-2);
    scroll-margin-block-end: calc(var(--tick-list-footer-height, 0px) + var(--wt-space-2));
  }
  .old-box-question p {
    margin: 0 0 var(--wt-space-2);
  }
`;

/** The heading over a restore page's confirmations. */
export function beforeRestoreHeading(): TemplateResult {
  const heading = t("restore.before");
  return html`<h2 class="confirm-heading before-restore" data-test="before-restore">
    ${heading}
  </h2>`;
}

/** What the box found, the question's lead sentence; null when it asked nothing. */
export function oldBoxSentence(opts: {
  liveSince: string | undefined;
  liveUnknown: boolean;
}): TemplateResult | string | null {
  if (opts.liveSince !== undefined) {
    const local = localTime(opts.liveSince, "absolute");
    if (local === null) return format("old_box.wrote_at", { time: opts.liveSince });
    const [before, after] = t("old_box.wrote_at").split("{time}");
    return html`${before}<time datetime=${opts.liveSince}>${local}</time>${after}`;
  }
  return opts.liveUnknown ? t("old_box.unchecked") : null;
}

/** The old box and its replacement can both need confirmation on the same page. */
export function oldBoxQuestion(opts: {
  successorNodeId?: string | null;
  liveSince: string | undefined;
  liveUnknown: boolean;
  checked: boolean;
  /** The owner tried to go on without answering. */
  invalid: boolean;
  /** The server's refusal of the answer, shown under the checkbox. */
  refusal?: string;
  onChange: (checked: boolean) => void;
}): TemplateResult | typeof nothing {
  const successor = opts.successorNodeId !== undefined;
  if (!successor && opts.liveSince === undefined && !opts.liveUnknown) return nothing;
  const prefix = successor ? "successor" : "old-box";
  const heading = t(successor ? "successor.heading" : "old_box.heading");
  return html`<div class="old-box-question">
    <h2
      class="confirm-heading"
      tabindex="-1"
      aria-describedby=${prefix + "-reason"}
      data-test=${prefix + "-heading"}
    >
      ${heading}
    </h2>
    ${redLine(successor ? t("successor.reason") : oldBoxSentence(opts), {
      id: prefix + "-reason",
      test: prefix + "-reason",
    })}
    ${tickGroup({
      name: successor ? "successor-gone" : "old-server-gone",
      inputIdPrefix: prefix + "-",
      rows: [
        {
          id: "gone",
          label: successor
            ? format("successor.gone", {
                id: opts.successorNodeId ? " " + shortNodeId(opts.successorNodeId) : "",
              })
            : t("old_box.gone"),
          description: t("old_box.consequence"),
          required: true,
          error: opts.invalid
            ? successor
              ? t("successor.problem")
              : oldBoxProblem()
            : opts.refusal,
        },
      ],
      getSelected: () => new Set(opts.checked ? ["gone"] : []),
      change: (selected) => opts.onChange(selected.has("gone")),
    })}
  </div>`;
}

/** Keeps what scrolls into view in `block` clear of the screen's button row, held at its foot. */
function clearButtonRow(root: ShadowRoot, block: HTMLElement): void {
  const row = root.querySelector("wt-form-actions")?.getBoundingClientRect().height ?? 0;
  block.style.setProperty("--tick-list-footer-height", `${row}px`);
}

/**
 * After a press that focused the unanswered tick, brings its whole row, the error under it
 * included, into view above the button row: focus alone does not scroll a box already on screen.
 */
export function revealOldBoxTick(root: ShadowRoot): void {
  const box = root.activeElement;
  const block = box?.closest<HTMLElement>(".old-box-question");
  if (!block || !box?.matches("input")) return;
  clearButtonRow(root, block);
  box.closest("li")!.scrollIntoView({ block: "nearest" });
}

/**
 * Moves focus to the question's heading or its tick, for when the question first appears, and brings
 * the whole question into view above the screen's button row, which stays held at the foot of the
 * screen and would otherwise cover the tick. The screen may still be filling in (the drive list
 * arrives later), so the question is brought back into view as the screen grows, until the
 * focus moves on or the person scrolls or types.
 */
export function focusOldBoxQuestion(
  root: ShadowRoot,
  prefix = "old-box",
  on: "heading" | "tick" = "heading",
): void {
  const target = root.querySelector<HTMLElement>(
    `[data-test=${prefix}-${on === "tick" ? "gone" : "heading"}]`,
  );
  const block = target?.closest<HTMLElement>(".old-box-question");
  if (!target || !block) return;
  target.focus({ preventScroll: true });
  const show = () => {
    clearButtonRow(root, block);
    block.scrollIntoView({ block: "nearest" });
  };
  const settling = new ResizeObserver(show);
  const stop = () => {
    settling.disconnect();
    target.removeEventListener("blur", stop);
    for (const type of ["wheel", "touchstart", "keydown"]) removeEventListener(type, stop, true);
  };
  target.addEventListener("blur", stop);
  for (const type of ["wheel", "touchstart", "keydown"]) addEventListener(type, stop, true);
  settling.observe(root.host);
}

/**
 * Tracks, for a screen, whether a press was made since the question last appeared, and focuses
 * the question once when it appears unless a refusal arrived with it.
 */
export class OldBoxPrompt {
  #preview?: RecoveryBackupPreview;
  #confirmed = false;
  #attempted = false;
  #focusSuccessor: "heading" | "tick" | "none" = "none";

  /** A page that opens with the reviewed backup passes `focus: "none"` and focuses its own heading. */
  review(
    preview?: RecoveryBackupPreview,
    { focus = "heading" }: { focus?: "heading" | "tick" | "none" } = {},
  ): void {
    if (this.#preview === preview) return;
    this.#preview = preview;
    this.forgetSuccessor();
    this.#focusSuccessor = this.#unconfirmed ? focus : "none";
  }

  /** Whether the person confirmed the replacement is off, for a page's unsaved changes. */
  get successorGone(): boolean {
    return this.#confirmed;
  }

  /** Clears the answer and the mark a press left, as a new review or a discarded draft does. */
  forgetSuccessor(): void {
    this.#confirmed = this.#attempted = false;
  }

  get #unconfirmed(): boolean {
    return this.#preview?.successorNodeId !== undefined && !this.#confirmed;
  }

  get successorInvalid(): boolean {
    return this.#attempted && this.#unconfirmed;
  }

  successorQuestion(update: () => void) {
    return oldBoxQuestion({
      successorNodeId: this.#preview?.successorNodeId,
      liveSince: undefined,
      liveUnknown: false,
      checked: this.#confirmed,
      invalid: this.successorInvalid,
      onChange: (checked) => {
        this.#confirmed = checked;
        update();
      },
    });
  }

  credentials(credentials: RecoveryRestoreCredentials): RecoveryRestoreCredentials {
    if (!this.#confirmed || !this.#preview) return credentials;
    // The manual entry's isolation tick covers both declarations together.
    const context = credentials.recoveryContext ?? {
      selectedSourceId: this.#preview.sourceId,
      oldBoxGone: true,
      soleRecovery: true,
    };
    return { ...credentials, recoveryContext: { ...context, successorGone: true } };
  }

  #shown = false;
  #pressed = false;
  #appeared = false;

  /** Call from `willUpdate`. */
  sync(shown: boolean, refused: boolean): void {
    const appeared = shown && !this.#shown;
    this.#shown = shown;
    if (appeared) this.#pressed = false;
    this.#appeared ||= appeared && !refused;
  }

  press(): void {
    this.#attempted = true;
    if (this.#shown) this.#pressed = true;
  }

  /** Whether a press was made since the question last appeared; an earlier press never marks its tick. */
  get pressed(): boolean {
    return this.#pressed;
  }

  /** Call from `updated`: focuses the question once after it appeared. */
  focus(root: ShadowRoot): void {
    const on = this.#focusSuccessor;
    if (on !== "none") {
      this.#focusSuccessor = "none";
      this.#appeared = false;
      return focusOldBoxQuestion(root, "successor", on);
    }
    if (!this.#appeared) return;
    this.#appeared = false;
    focusOldBoxQuestion(root);
  }
}
