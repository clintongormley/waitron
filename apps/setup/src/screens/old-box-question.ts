import { css, html, nothing, type TemplateResult } from "lit";
import { shortNodeId } from "@waitron/shared";
import { formMessageStyles, tickGroup } from "@waitron/ui";
import { format, localTime, t } from "../i18n/t.js";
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
`;

/** The heading over a restore page's confirmations. */
export function beforeRestoreHeading(): TemplateResult {
  const heading = t("restore.before");
  return html`<h2 class="confirm-heading before-restore" data-test="before-restore">
    ${heading}
  </h2>`;
}

export function oldBoxSentence(liveSince: string): TemplateResult | string {
  const local = localTime(liveSince, "absolute");
  if (local === null) return format("old_box.wrote_at", { time: liveSince });
  const [before, after] = t("old_box.wrote_at").split("{time}");
  return html`${before}<time datetime=${liveSince}>${local}</time>${after}`;
}

export function oldBoxQuestion(opts: {
  successorNodeId?: string | null;
  checked: boolean;
  invalid: boolean;
  onChange: (checked: boolean) => void;
}): TemplateResult | typeof nothing {
  if (opts.successorNodeId === undefined) return nothing;
  return html`<div class="old-box-question">
    <h2 class="confirm-heading" tabindex="-1" data-test="successor-heading">
      ${t("successor.heading")}
    </h2>
    ${tickGroup({
      name: "successor-gone",
      inputIdPrefix: "successor-",
      rows: [
        {
          id: "gone",
          label: opts.successorNodeId
            ? format("successor.gone", { id: " " + shortNodeId(opts.successorNodeId) })
            : t("successor.unknown"),
          description: t("old_box.consequence"),
          required: true,
          error: opts.invalid ? t("successor.problem") : undefined,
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
export function focusOldBoxQuestion(root: ShadowRoot): void {
  const heading = root.querySelector<HTMLElement>("[data-test=successor-heading]");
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
