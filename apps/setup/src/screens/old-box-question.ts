import { css, html, nothing, type TemplateResult } from "lit";
import { shortNodeId } from "@waitron/shared";
import { formMessageStyles, tickGroup } from "@waitron/ui";
import { format, localTime, t } from "../i18n/t.js";
import { redLine } from "./red-line.js";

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
  ${formMessageStyles}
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
    --wt-form-message-margin: 0 0 var(--wt-space-2);
    margin-block-end: var(--wt-space-5);
    scroll-margin-block-start: var(--wt-space-2);
    scroll-margin-block-end: calc(var(--tick-list-footer-height, 0px) + var(--wt-space-2));
  }
  .old-box-question time {
    white-space: nowrap;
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
  reason?: string | null;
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
      aria-describedby=${opts.reason === null ? nothing : prefix + "-reason"}
      data-test=${prefix + "-heading"}
    >
      ${heading}
    </h2>
    ${
      opts.reason === null
        ? nothing
        : redLine(successor ? (opts.reason ?? t("successor.reason")) : oldBoxSentence(opts), {
            id: prefix + "-reason",
            test: prefix + "-reason",
          })
    }
    ${tickGroup({
      name: successor ? "successor-gone" : "old-server-gone",
      inputIdPrefix: prefix + "-",
      rows: [
        {
          id: "gone",
          label: successor
            ? opts.successorNodeId
              ? format("successor.gone", { id: " " + shortNodeId(opts.successorNodeId) })
              : t("successor.unknown")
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

/**
 * Keeps what scrolls into view in `block` clear of the screen's button row, held at its foot. The
 * extra space, with the scroll margin's own, also clears the strip a held row draws above itself
 * when it shows a refusal.
 */
function clearButtonRow(root: ShadowRoot, block: HTMLElement): void {
  const row = root.querySelector("wt-form-actions")?.getBoundingClientRect().height ?? 0;
  block.style.setProperty("--tick-list-footer-height", `calc(${row}px + var(--wt-space-2))`);
}

/**
 * After a press that focused an unanswered tick, brings its whole row, the error under it
 * included, into view above the button row: focus alone can leave the error covered.
 */
export function revealUnansweredTick(root: ShadowRoot): void {
  const box = root.activeElement;
  const list = box?.closest<HTMLElement>(".tick-list");
  if (!list || !box?.matches("input")) return;
  clearButtonRow(root, list);
  box.closest("li")!.scrollIntoView({ block: "nearest" });
}

/**
 * Moves focus to the question's heading, for when the question first appears, and brings the
 * whole question into view above the screen's button row, which stays held at the foot of the
 * screen and would otherwise cover the tick. The screen may still be filling in (the drive list
 * arrives later), so the question is brought back into view as the screen grows, until the
 * heading loses focus or the person scrolls or types.
 */
export function focusOldBoxQuestion(root: ShadowRoot, prefix = "old-box"): void {
  const heading = root.querySelector<HTMLElement>(`[data-test=${prefix}-heading]`);
  const block = heading?.closest<HTMLElement>(".old-box-question");
  if (!heading || !block) return;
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
