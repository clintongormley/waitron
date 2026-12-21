import { type WtButton } from "./components/wt-button.js";
import "./components/wt-button.js";
import "./components/wt-placeholder.js";
import "./components/wt-spinner.js";
import { css, html, nothing } from "lit";
import { dangerIcon, dangerPanelStyles } from "./danger-panel.js";
import type { FirstReadView } from "./first-read.js";
import { WtDialog } from "./components/wt-dialog.js";
import type { WtTopBar } from "./components/wt-top-bar.js";
import { focusAsHeading } from "./heading-focus.js";
import { composedContains, deepActiveElement } from "./tabbable.js";

export const firstReadNoticeBaseStyles = css`
  .first-content-read {
    position: relative;
    display: grid;
    gap: var(--wt-space-2);
    min-block-size: calc(var(--wt-tap-min) * 4);
    align-content: start;
  }

  .first-content-read wt-placeholder {
    min-block-size: var(--wt-tap-min);
  }

  .read-list-shapes {
    display: grid;
    gap: var(--wt-space-3);
    padding: var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
    background: var(--wt-color-surface);
  }

  .read-list-shapes wt-placeholder:nth-child(2) {
    inline-size: 70%;
  }
  .read-list-shapes wt-placeholder:nth-child(3) {
    inline-size: 85%;
  }
  .read-list-shapes wt-placeholder:nth-child(4) {
    inline-size: 60%;
  }

  .first-read-notice {
    position: absolute;
    inset-block-start: var(--wt-space-3);
    inset-inline: 0;
    z-index: 1;
  }

  .read-list-shapes + .first-read-notice[data-stage="waiting"]:not(.inline) {
    inset-block-start: calc(var(--wt-space-4) + 1px);
    min-block-size: var(--wt-tap-min);
  }

  .first-read-notice.inline {
    position: relative;
    inset: auto;
    z-index: auto;
  }

  .first-read-notice[data-stage="waiting"] {
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    padding: var(--wt-space-3) var(--wt-space-4);
    border-radius: var(--wt-radius-lg);
    font-size: var(--wt-font-size-md);
    background: var(--wt-color-surface-lifted);
    color: var(--wt-color-text-muted);
    box-shadow: var(--wt-shadow-2);
  }

  .first-read-notice wt-spinner {
    --wt-spinner-track: var(--wt-color-border);
    --wt-spinner-arc: var(--wt-color-primary);
    flex: none;
    inline-size: var(--wt-space-4);
    block-size: var(--wt-space-4);
  }

  .first-read-notice :is([role="alert"], [role="status"]):not([data-first-read-status]) {
    position: absolute;
  }

  .first-read-notice wt-button {
    flex: none;
    margin-inline-start: auto;
  }

  @media (forced-colors: active) {
    .first-read-notice[data-stage="waiting"] {
      outline: 1px solid CanvasText;
    }
  }
`;

export const firstReadNoticeStyles = css`
  ${firstReadNoticeBaseStyles}
  ${dangerPanelStyles(".first-read-notice[data-first-read-failed]")}

  .first-read-notice[data-first-read-failed] > [role="alert"] {
    flex-basis: min-content;
    overflow-wrap: break-word;
  }

  .first-read-notice[data-first-read-failed] [data-danger-title] {
    text-wrap: balance;
  }

  .first-read-notice[data-first-read-failed] > wt-button {
    margin-inline-start: auto;
    max-inline-size: 100%;
  }

  .first-read-notice.inline[data-first-read-failed] {
    border: 1px solid var(--wt-color-danger-pulse-dim);
    box-shadow: none;
  }

  .read-kept:has(> [data-first-read-failed]:not(.inline)) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .read-kept:has(> [data-first-read-failed]:not(.inline))
    > :is(.read-kept-content, [data-first-read-failed]) {
    grid-area: 1 / 1;
  }
  .read-kept > [data-first-read-failed]:not(.inline) {
    position: relative;
    inset: auto;
    align-self: start;
    margin-block-start: var(--wt-floating-refusal-offset, 0px);
  }
  .read-kept:has(> [data-first-read-failed]:not(.inline)) > .read-kept-content,
  .read-kept[data-dim-under-inline]:has(> [data-first-read-failed]) > .read-kept-content {
    isolation: isolate;
    opacity: var(--wt-opacity-disabled);
  }
`;

export function firstReadNotice(
  view: FirstReadView | { failed: string },
  copy: { waiting: string; retry: string; unreachable?: string; connectionDetail?: string },
  retry?: ((event: Event) => unknown) | { whileWaiting: (event: Event) => void },
  inline = false,
  retrying = false,
) {
  const stage = typeof view === "object" ? "failed" : view;
  const waiting = stage === "waiting";
  const unreachable = stage === "unreachable";
  const failed = stage === "failed" || unreachable;
  const retryAction =
    failed && typeof retry === "function"
      ? retry
      : waiting && typeof retry === "object"
        ? retry.whileWaiting
        : undefined;
  const detail = unreachable ? copy.connectionDetail : undefined;
  const errorMessage = unreachable
    ? detail === undefined
      ? copy.unreachable
      : html`<strong data-danger-title>${copy.unreachable}</strong>
          <p>${detail}</p>`
    : typeof view === "object"
      ? view.failed
      : nothing;
  // Keep the alert flush with its text when a screen preserves line breaks.
  // prettier-ignore
  return html`<div
    class=${inline ? "first-read-notice inline" : "first-read-notice"}
    data-stage=${stage}
    ?data-first-read-failed=${failed}
  >
    ${waiting ? html`<wt-spinner decorative></wt-spinner>` : nothing}
    ${failed ? dangerIcon(unreachable ? "no-wifi" : "warning") : nothing}
    <div role="status" ?data-first-read-status=${!failed}>${waiting ? copy.waiting : nothing}</div>
    <div
      role="alert"
      ?data-first-read-status=${failed}
      ?data-floor-read-failed=${failed}
      ?data-danger-title=${failed && detail === undefined}
      ?data-danger-words=${detail !== undefined}
    >${errorMessage}</div>
    ${
      retryAction !== undefined
        ? html`<wt-button
            variant="secondary"
            data-floor-retry
            data-first-read-retry
            ?loading=${retrying}
            @click=${function (this: unknown, event: Event) {
              const button = event.currentTarget as WtButton;
              if (button.loading) return;
              const keepFocus = holdRetryFocus(button);
              const read: unknown = retryAction.call(this, event);
              if (read instanceof Promise) {
                button.loading = true;
                const settled = (result?: unknown) => {
                  button.loading = false;
                  keepFocus?.(result instanceof HTMLElement && result.localName === "wt-top-bar" ? result : undefined);
                };
                void read.then(settled, () => settled());
              }
            }}
            >${copy.retry}</wt-button
          >`
        : nothing
    }
  </div>`;
}

type Heading = WtDialog | WtTopBar | HTMLElement;

/** Called as a retry button is pressed. When it holds focus, returns what to call once the read
 * has settled: a keyboard user whose button went away lands on the same panel's Try again drawn
 * again, or, with none, on the heading of the window or screen holding it. */
export function holdRetryFocus(button: Element): ((replacement?: HTMLElement) => void) | undefined {
  if (!composedContains(button, deepActiveElement())) return undefined;
  const root = button.getRootNode() as Document | ShadowRoot;
  const heading = retryHeading(button);
  const again = retryDrawnAgain(button, root);
  return (replacement) =>
    void placeFocusAfterRetry(root, again, heading?.isConnected ? heading : replacement);
}

/** The heading of the window or screen holding `button`: at each shadow root outward, an enclosing
 * window, then a till top bar, then an `h1`. */
function retryHeading(button: Element): Heading | undefined {
  for (let at: Element = button; ;) {
    for (let el: Element | null = at; el; el = el.parentElement) {
      if (el instanceof WtDialog) return el;
      const dialog = el.assignedSlot?.closest("wt-modal, wt-dialog");
      if (dialog instanceof WtDialog) return dialog;
    }
    const root = at.getRootNode() as Document | ShadowRoot;
    const heading =
      root.querySelector<HTMLElement>("wt-top-bar") ?? root.querySelector<HTMLElement>("h1");
    if (heading) return heading;
    if (!(root instanceof ShadowRoot)) return undefined;
    at = root.host;
  }
}

const retrySelector = "[data-first-read-retry]";

/** Finds, once the read has settled, the pressed panel's Try again drawn again: under the nearest
 * element that held the old one and is still on the page, the one Try again that was not there at
 * click time and sits inside elements with the same names and attributes as the old one's. With
 * none, or more than one, it finds nothing. */
function retryDrawnAgain(button: Element, root: ParentNode): () => HTMLElement | undefined {
  const before = new Set(root.querySelectorAll(retrySelector));
  const held: Element[] = [];
  for (let at = button.parentElement; at; at = at.parentElement) held.push(at);
  const place = (from: Element, scope: ParentNode) => {
    if (from.parentElement === scope) return "";
    const steps: string[] = [];
    // The notice's own element changes with its stage, so the walk starts above it.
    for (let at = from.parentElement?.parentElement; at && at !== scope; at = at.parentElement)
      steps.push(
        `${at.localName}[${[...at.attributes]
          .map((a) => `${a.name}=${a.value}`)
          .sort()
          .join(" ")}]`,
      );
    return steps.join("<");
  };
  return () => {
    if (button.isConnected) return button as HTMLElement;
    const scope: ParentNode = held.find((el) => el.isConnected) ?? root;
    const old = place(button, scope);
    const found = [...scope.querySelectorAll<HTMLElement>(retrySelector)].filter(
      (again) => !before.has(again) && place(again, scope) === old,
    );
    return found.length === 1 ? found[0] : undefined;
  };
}

/** Once the retried read has settled and every host has drawn its result, a keyboard user whose
 * Try again went away lands on the same panel's Try again drawn again, or, with none, on the
 * heading. Focus the screen moved elsewhere stays. */
async function placeFocusAfterRetry(
  root: Node,
  again: () => HTMLElement | undefined,
  heading: Heading | undefined,
): Promise<void> {
  const hosts: Element[] = [];
  for (let at = root; at instanceof ShadowRoot; at = at.host.getRootNode()) hosts.unshift(at.host);
  // Outermost first: a host passes the result to the one inside it as it draws.
  for (const host of hosts)
    if ("updateComplete" in host)
      await (host as { updateComplete: Promise<unknown> }).updateComplete;
  const focused = deepActiveElement();
  if (focused !== null && focused !== document.body) return;
  const retry = again();
  if (retry) retry.focus();
  else if (heading?.isConnected !== true) return;
  else if (heading instanceof WtDialog || heading.localName === "wt-top-bar")
    (heading as WtDialog | WtTopBar).focusHeading();
  else focusAsHeading(heading);
}

export function listReadShapes() {
  return html`<div class="read-list-shapes" aria-hidden="true">
    <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder>
    <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder>
  </div>`;
}

export function keptRead(notice: unknown, content: unknown, greyUnderInline = false) {
  return html`<div class="read-kept" ?data-dim-under-inline=${greyUnderInline}>
    ${notice}
    <div class="read-kept-content">${content}</div>
  </div>`;
}
