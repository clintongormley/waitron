import { css, html, nothing, type TemplateResult } from "lit";
import { tickGroup } from "@waitron/ui";
import { dangerPanelIcon } from "@waitron/ui/src/danger-panel.js";
import { format, localTime, t } from "../i18n/t.js";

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
  /* Not formMessage: that marks a form refusal (role="alert"); this is the heading's description. */
  .old-box-reason {
    display: flex;
    gap: var(--wt-space-2);
    align-items: flex-start;
    font-size: var(--wt-space-4);
    font-weight: var(--wt-font-weight-bold);
    line-height: 1.35;
    text-wrap: pretty;
    color: var(--wt-color-danger);
  }
  .old-box-reason-icon {
    flex: none;
    display: inline-flex;
    inline-size: calc(var(--wt-space-5) - var(--wt-space-1));
    block-size: calc(var(--wt-space-5) - var(--wt-space-1));
  }
  .old-box-reason-icon svg {
    inline-size: 100%;
    block-size: 100%;
  }
`;

/** The heading over the page's I confirm tick. */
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

/**
 * The server refused because the old server may still be writing to its bucket
 * (`restore.stream_source_live` with a time, `liveSince`) or because that could not be checked
 * (`restore.stream_source_unchecked`, or `restore.stream_source_live` without a time;
 * `liveUnknown`). Renders the heading, what the box found and the one required tick that lets
 * the owner go on; nothing when neither is set. The calling screen includes `tickListStyles`.
 */
export function oldBoxQuestion(opts: {
  liveSince: string | undefined;
  liveUnknown: boolean;
  checked: boolean;
  /** The owner tried to go on without answering. */
  invalid: boolean;
  /** The server's refusal of the answer, shown under the checkbox. */
  refusal?: string;
  onChange: (checked: boolean) => void;
}): TemplateResult | typeof nothing {
  if (opts.liveSince === undefined && !opts.liveUnknown) return nothing;
  const heading = t("old_box.heading");
  return html`<div class="old-box-question">
    <h2
      class="confirm-heading"
      tabindex="-1"
      aria-describedby="old-box-reason"
      data-test="old-box-heading"
    >
      ${heading}
    </h2>
    <p id="old-box-reason" class="old-box-reason" data-test="old-box-reason">
      <span class="old-box-reason-icon">${dangerPanelIcon("warning")}</span
      ><span>${oldBoxSentence(opts)}</span>
    </p>
    ${tickGroup({
      name: "old-server-gone",
      inputIdPrefix: "old-box-",
      rows: [
        {
          id: "gone",
          label: t("old_box.gone"),
          description: t("old_box.consequence"),
          required: true,
          error: opts.invalid ? oldBoxProblem() : opts.refusal,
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
  const block = root.querySelector<HTMLElement>(".old-box-question");
  const box = block?.querySelector("[data-test=old-box-gone]");
  if (!block || !box || root.activeElement !== box) return;
  clearButtonRow(root, block);
  box.closest("li")!.scrollIntoView({ block: "nearest" });
}

/**
 * Moves focus to the question's heading, for when the question first appears, and brings the
 * whole question into view above the screen's button row, which stays held at the foot of the
 * screen and would otherwise cover the tick. The screen may still be filling in (the drive list
 * arrives later), so the question is brought back into view as the screen grows, until the
 * heading loses focus or the person scrolls or types.
 */
export function focusOldBoxQuestion(root: ShadowRoot): void {
  const block = root.querySelector<HTMLElement>(".old-box-question");
  if (!block) return;
  const heading = block.querySelector<HTMLElement>("[data-test=old-box-heading]")!;
  heading.focus({ preventScroll: true });
  const show = () => {
    clearButtonRow(root, block);
    block.scrollIntoView({ block: "nearest" });
  };
  const settling = new ResizeObserver(show);
  const stop = () => {
    settling.disconnect();
    heading.removeEventListener("blur", stop);
    for (const type of ["wheel", "touchstart", "keydown"]) removeEventListener(type, stop, true);
  };
  heading.addEventListener("blur", stop);
  for (const type of ["wheel", "touchstart", "keydown"]) addEventListener(type, stop, true);
  settling.observe(root.host);
}

/**
 * Tracks, for a screen, whether a press was made since the question last appeared, and focuses
 * the question once when it appears unless a refusal arrived with it.
 */
export class OldBoxPrompt {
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
    if (this.#shown) this.#pressed = true;
  }

  /** Whether a press was made since the question last appeared; an earlier press never marks its tick. */
  get pressed(): boolean {
    return this.#pressed;
  }

  /** Call from `updated`: focuses the question once after it appeared. */
  focus(root: ShadowRoot): void {
    if (!this.#appeared) return;
    this.#appeared = false;
    focusOldBoxQuestion(root);
  }
}
