import { html, LitElement, nothing, render } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { mountThemed } from "./a11y-helpers.js";
import { popoverBaseStyles as baseStyles } from "./base-styles.js";
import "./components/wt-modal.js";
import "./components/wt-top-bar.js";
import { dangerIcon } from "./danger-panel.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  keptRead,
  listReadShapes,
} from "./first-read-notice.js";
import { deepActiveElement } from "./tabbable.js";
import { cleanup, host, mount } from "./test-helpers.js";

afterEach(() => {
  cleanup();
});

const copy = {
  waiting: "Waiting for the box…",
  unreachable: "Can't reach the box",
  retry: "Try again",
};

it("keeps the failure retry out of the waiting notice", async () => {
  const view = await mount("<div></div>");
  render(
    firstReadNotice("waiting", copy, () => {}),
    view,
  );
  expect(view.querySelector("[role=status]")!.textContent).toContain(copy.waiting);
  expect(view.querySelector("[data-first-read-retry]")).toBeNull();
});

it("offers a retry during a wait when the caller asks for it", async () => {
  const view = await mount("<div></div>");
  const retry = vi.fn();
  render(firstReadNotice("waiting", copy, { whileWaiting: retry }), view);
  await userEvent.click(view.querySelector("[data-first-read-retry]")!);
  expect(retry).toHaveBeenCalledOnce();
});

it("offers the supplied retry on a connection failure", async () => {
  const view = await mount("<div></div>");
  const retry = vi.fn();
  render(firstReadNotice("unreachable", copy, retry), view);
  expect(view.querySelector("[role=alert]")!.textContent?.trim()).toBe(copy.unreachable);
  await userEvent.click(view.querySelector("[data-first-read-retry]")!);
  expect(retry).toHaveBeenCalledOnce();
  render(firstReadNotice("unreachable", copy), view);
  expect(view.querySelector("[data-first-read-retry]")).toBeNull();
});

it("keeps the retry in place, focused and ignoring presses, while the read is out", async () => {
  const view = await mount("<div></div>");
  const retry = vi.fn();
  const failed = { failed: "Could not load tables." };
  render(firstReadNotice(failed, copy, retry, true), view);
  const button = view.querySelector<HTMLElement>("[data-first-read-retry]")!;
  const inner = () => button.shadowRoot!.querySelector("button")!;
  await userEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  expect(inner().getAttribute("aria-disabled")).toBeNull();
  render(firstReadNotice(failed, copy, retry, true, true), view);
  await (button as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  expect(view.querySelector("[data-first-read-retry]")).toBe(button);
  expect(inner().getAttribute("aria-disabled")).toBe("true");
  expect(button.shadowRoot!.activeElement).toBe(inner());
  await userEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  render(firstReadNotice(failed, copy, retry, true, false), view);
  await userEvent.click(button);
  expect(retry).toHaveBeenCalledTimes(2);
});

it("shows a promised retry as busy and ignores another press until it settles", async () => {
  const view = await mount("<div></div>");
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const retry = vi.fn(() => pending);
  render(firstReadNotice("unreachable", copy, retry), view);
  const button = view.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;
  await userEvent.click(button);
  expect(button.loading).toBe(true);
  await userEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  finish();
  await expect.poll(() => button.loading).toBe(false);
  expect(button.shadowRoot!.activeElement?.localName).toBe("button");
});

it("paints a failed read as a danger notice with a separate retry control", async () => {
  const view = await mount("<div></div>");
  render(
    firstReadNotice({ failed: "Could not load tables." }, copy, () => {}),
    view,
  );
  const notice = view.querySelector("[data-first-read-failed]")!;
  expect(notice.querySelector("[role=alert]")?.textContent?.trim()).toBe("Could not load tables.");
  expect(notice.querySelector("[role=alert] wt-button")).toBeNull();
  expect(notice.querySelector("wt-button")?.textContent?.trim()).toBe("Try again");
  const style = document.createElement("style");
  style.textContent = firstReadNoticeStyles.cssText;
  view.append(style);
  const swatch = view.appendChild(document.createElement("div"));
  swatch.style.backgroundColor = "var(--wt-color-notice-danger-tint)";
  swatch.style.boxShadow = "var(--wt-shadow-2)";
  expect(getComputedStyle(notice).backgroundColor).toBe(getComputedStyle(swatch).backgroundColor);
  expect(getComputedStyle(notice).boxShadow).toBe(getComputedStyle(swatch).boxShadow);
  expect(getComputedStyle(notice).borderTopWidth).toBe("0px");

  render(
    firstReadNotice({ failed: "Could not load tables." }, copy, () => {}, true),
    view,
  );
  swatch.style.borderColor = "var(--wt-color-danger-pulse-dim)";
  expect(getComputedStyle(notice).borderTopColor).toBe(getComputedStyle(swatch).borderTopColor);
  expect(getComputedStyle(notice).borderTopWidth).toBe("1px");
  expect(getComputedStyle(notice).boxShadow).toBe("none");
});

it("draws the no-WiFi icon for an unreachable box and the warning icon for any other failure", async () => {
  const view = await mount("<div></div>");
  const iconPath = (template: Parameters<typeof render>[0]) => {
    const holder = document.createElement("div");
    render(template, holder);
    return holder.querySelector("[data-danger-icon] path")!.getAttribute("d");
  };
  const drawnPath = () => view.querySelector("[data-danger-icon] path")?.getAttribute("d");
  render(
    firstReadNotice("unreachable", copy, () => {}),
    view,
  );
  expect(drawnPath()).toBe(iconPath(dangerIcon("no-wifi")));
  render(
    firstReadNotice({ failed: "Could not load tables." }, copy, () => {}),
    view,
  );
  expect(drawnPath()).toBe(iconPath(dangerIcon("warning")));
});

it.each(["light", "dark"] as const)(
  "keeps framed loading shapes visible and motionless in %s",
  async (theme) => {
    const view = await mountThemed('<div class="first-content-read"></div>', theme);
    render(listReadShapes(), view);
    const style = document.createElement("style");
    style.textContent = firstReadNoticeStyles.cssText;
    host.append(style);
    const shape = view.querySelector("wt-placeholder")!;
    expect(getComputedStyle(shape.parentElement!)).toMatchObject({ gap: "12px", padding: "16px" });
    host.style.setProperty("--wt-color-surface-sunken", "var(--wt-color-bg)");
    const reference = host.appendChild(document.createElement("div"));
    reference.style.backgroundColor = "var(--wt-color-border)";
    expect(getComputedStyle(shape).backgroundColor).toBe(
      getComputedStyle(reference).backgroundColor,
    );
    expect(getComputedStyle(shape).animationName).toBe("none");
    expect(shape.getAttribute("aria-hidden")).toBe("true");
  },
);

it("covers the first framed loading shape with the waiting notice", async () => {
  const view = await mountThemed('<div class="first-content-read"></div>', "light");
  render([listReadShapes(), firstReadNotice("waiting", copy)], view);
  const style = document.createElement("style");
  style.textContent = firstReadNoticeStyles.cssText;
  host.append(style);
  const shape = view.querySelector("wt-placeholder")!.getBoundingClientRect();
  const notice = view.querySelector('[data-stage="waiting"]')!.getBoundingClientRect();
  expect(notice.top).toBeLessThanOrEqual(shape.top);
  expect(notice.bottom).toBeGreaterThanOrEqual(shape.bottom);
});

async function mountKept(inline: boolean, offset?: string, greyUnderInline?: boolean) {
  const view = await mount("<div></div>");
  if (offset) view.style.setProperty("--wt-floating-refusal-offset", offset);
  const style = document.createElement("style");
  style.textContent = firstReadNoticeStyles.cssText;
  host.append(style);
  const failed = { failed: "Could not load tables." };
  render(
    html`${keptRead(
        firstReadNotice(failed, copy, () => {}, inline),
        html`<p style="margin: 0">One table</p>`,
        greyUnderInline,
      )}
      <p data-after style="margin: 0">After</p>`,
    view,
  );
  const panel = view.querySelector("[data-first-read-failed]")!;
  await panel.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button")!.updateComplete;
  const content = view.querySelector(".read-kept-content")!;
  const box = (element: Element) => element.getBoundingClientRect();
  return {
    panel,
    content,
    frameBox: box(view.querySelector(".read-kept")!),
    panelBox: box(panel),
    contentBox: box(content),
    afterBox: box(view.querySelector("[data-after]")!),
  };
}

it.each([true, false])(
  "keeps Try again to the right of a wrapping failure (inline %s)",
  async (inline) => {
    const { panel } = await mountKept(inline);
    panel.setAttribute("style", "inline-size: 260px");
    const words = panel.querySelector("[role=alert]")!.getBoundingClientRect();
    const retry = panel.querySelector("wt-button")!.getBoundingClientRect();
    expect(retry.left).toBeGreaterThanOrEqual(words.right);
    expect(retry.top).toBeLessThan(words.bottom);
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  },
);

it("keeps a wrapped retry against the right edge when a word would split", async () => {
  const { panel } = await mountKept(true);
  panel.setAttribute("style", "inline-size: 180px");
  const words = panel.querySelector("[role=alert]")!;
  words.textContent = "Connection failed.";
  const retry = panel.querySelector("wt-button")!.getBoundingClientRect();
  const message = words.getBoundingClientRect();
  expect(retry.top).toBeGreaterThanOrEqual(message.bottom);
  expect(retry.right).toBeCloseTo(message.right, 0);
});

it("greys the content kept under a floating panel, and not under an inline one", async () => {
  const floating = await mountKept(false);
  expect(Number(getComputedStyle(floating.content).opacity)).toBeLessThan(1);
  expect(getComputedStyle(floating.panel).opacity).toBe("1");
  expect(floating.contentBox.top).toBeLessThan(floating.panelBox.bottom);
  const inline = await mountKept(true);
  expect(getComputedStyle(inline.content).opacity).toBe("1");
  expect(inline.contentBox.top).toBeGreaterThanOrEqual(inline.panelBox.bottom);
});

it("greys the content under an inline panel, clear of it, when the caller asks", async () => {
  const { panel, content, panelBox, contentBox } = await mountKept(true, undefined, true);
  expect(Number(getComputedStyle(content).opacity)).toBeLessThan(1);
  expect(getComputedStyle(panel).opacity).toBe("1");
  expect(contentBox.top).toBeGreaterThanOrEqual(panelBox.bottom);
});

it("greys nothing while no read has failed, even when the caller asks for it under an inline panel", async () => {
  const view = await mount("<div></div>");
  const style = document.createElement("style");
  style.textContent = firstReadNoticeStyles.cssText;
  host.append(style);
  render(keptRead(nothing, html`<p>One table</p>`, true), view);
  expect(getComputedStyle(view.querySelector(".read-kept-content")!).opacity).toBe("1");
});

it("grows the frame to hold a panel taller than the content it keeps", async () => {
  const { frameBox, panelBox, afterBox } = await mountKept(false);
  expect(panelBox.bottom).toBeLessThanOrEqual(frameBox.bottom + 0.5);
  expect(afterBox.top).toBeGreaterThanOrEqual(panelBox.bottom - 0.5);
});

it("starts the floating panel at the top of the kept content, or at the offset its parent sets", async () => {
  const plain = await mountKept(false);
  expect(plain.panelBox.top).toBeCloseTo(plain.frameBox.top, 0);
  const offset = await mountKept(false, "20px");
  expect(offset.panelBox.top).toBeCloseTo(offset.frameBox.top + 20, 0);
});

it("keeps the content's own elements when a later read fails", async () => {
  const view = await mount("<div></div>");
  const draw = (notice: unknown) =>
    render(keptRead(notice, html`<input aria-label="Table name" />`), view);
  draw(nothing);
  const input = view.querySelector("input")!;
  await userEvent.type(input, "Terrace");
  draw(firstReadNotice({ failed: "Could not load tables." }, copy, () => {}));
  expect(view.querySelector("[data-first-read-failed]")).not.toBeNull();
  expect(view.querySelector("input")).toBe(input);
  expect(input.value).toBe("Terrace");
  expect(document.activeElement).toBe(input);
});

type Read = (screen: RetryScreen) => Promise<unknown>;

class RetryScreen extends LitElement {
  static override styles = [baseStyles, firstReadNoticeStyles];
  static override properties = {
    failed: { type: Boolean },
    loading: { type: Boolean },
    chrome: { attribute: false },
  };
  failed = true;
  loading = false;
  chrome: "h1" | "top-bar" | "h1-then-top-bar" | "dialog" = "h1";
  read: Read = async () => {};
  onUpdate?: () => void;

  protected override willUpdate(): void {
    this.onUpdate?.();
  }

  override render() {
    const panel = this.loading
      ? html`<p>Loading</p>`
      : this.failed
        ? firstReadNotice({ failed: "Could not load tables." }, copy, () => this.read(this))
        : html`<p>Tables</p>`;
    if (this.chrome === "dialog")
      return html`<wt-modal heading="Tables" open
        >${panel}<button slot="footer">Close</button></wt-modal
      >`;
    const bar = html`<wt-top-bar heading="Tables"></wt-top-bar>`;
    return html`${this.chrome === "top-bar" ? bar : html`<h1>Tables</h1>`}
      ${this.chrome === "h1-then-top-bar" ? bar : nothing}
      <button data-test="other">Other</button>${panel}`;
  }
}
customElements.define("test-retry-screen", RetryScreen);

async function retryScreen(chrome: RetryScreen["chrome"], read: Read) {
  const screen = (await mount("<test-retry-screen></test-retry-screen>")) as RetryScreen;
  screen.chrome = chrome;
  screen.read = read;
  await screen.updateComplete;
  const retry = deepQuery(screen, "[data-first-read-retry]")!;
  retry.focus();
  await userEvent.keyboard("{Enter}");
  return screen;
}

function deepQuery(from: Element, selector: string): HTMLElement | null {
  const root = from.shadowRoot ?? from;
  const found = root.querySelector<HTMLElement>(selector);
  if (found) return found;
  for (const child of root.querySelectorAll("*")) {
    const inner = child.shadowRoot ? deepQuery(child, selector) : null;
    if (inner) return inner;
  }
  return null;
}

const loads: Read = async (screen) => {
  screen.failed = false;
};

it("moves keyboard focus from Try again to the screen's heading once the retried read loads", async () => {
  const screen = await retryScreen("h1", loads);
  const heading = screen.shadowRoot!.querySelector("h1")!;
  await vi.waitFor(() => expect(screen.shadowRoot!.activeElement).toBe(heading));
  expect(getComputedStyle(heading).outlineStyle).toBe("none");
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=other]")!.focus();
  expect(heading.hasAttribute("tabindex")).toBe(false);
});

it("moves focus to a till screen's top bar heading once the retried read loads", async () => {
  const screen = await retryScreen("top-bar", loads);
  const bar = screen.shadowRoot!.querySelector("wt-top-bar")!;
  await vi.waitFor(() =>
    expect(bar.shadowRoot!.activeElement).toBe(bar.shadowRoot!.querySelector("h2")),
  );
});

it("moves focus to the window's heading once a read retried inside it loads", async () => {
  let afterPanel: Element | null = null;
  const screen = await retryScreen("dialog", async (screen) => {
    screen.failed = false;
    await screen.updateComplete;
    afterPanel = deepActiveElement();
  });
  const modal = screen.shadowRoot!.querySelector("wt-modal")!;
  const heading = modal.shadowRoot!.querySelector("h2")!;
  await vi.waitFor(() => expect(modal.shadowRoot!.activeElement).toBe(heading));
  expect(afterPanel).toBe(document.body);
});

it("keeps focus on a Try again drawn again for a read that failed without rejecting", async () => {
  const screen = await retryScreen("h1", async (screen) => {
    screen.loading = true;
    await screen.updateComplete;
    screen.loading = false;
  });
  await vi.waitFor(() =>
    expect(screen.shadowRoot!.activeElement?.hasAttribute("data-first-read-retry")).toBe(true),
  );
});

it("keeps focus on Try again when the retried read is refused", async () => {
  const screen = await retryScreen("h1", () => Promise.reject(new Error("refused")));
  const retry = screen.shadowRoot!.querySelector("[data-first-read-retry]")!;
  await vi.waitFor(() => expect((retry as HTMLElementTagNameMap["wt-button"]).loading).toBe(false));
  await screen.updateComplete;
  expect(screen.shadowRoot!.activeElement).toBe(retry);
});

it("returns focus lost while the read was out to a Try again still on the page", async () => {
  const screen = await retryScreen("h1", async () => {
    (deepActiveElement() as HTMLElement).blur();
    throw new Error("refused");
  });
  const retry = screen.shadowRoot!.querySelector("[data-first-read-retry]");
  await vi.waitFor(() => expect(screen.shadowRoot!.activeElement).toBe(retry));
});

it("leaves focus where the screen moved it as the panel went", async () => {
  const screen = await retryScreen("h1", async (screen) => {
    screen.onUpdate = () =>
      screen.shadowRoot!.querySelector<HTMLElement>("[data-test=other]")!.focus();
    screen.failed = false;
  });
  const other = screen.shadowRoot!.querySelector("[data-test=other]");
  await vi.waitFor(() => expect(screen.shadowRoot!.activeElement).toBe(other));
  await new Promise(requestAnimationFrame);
  expect(screen.shadowRoot!.activeElement).toBe(other);
});

class TwoPanelScreen extends LitElement {
  static override styles = [baseStyles, firstReadNoticeStyles];
  static override properties = {
    first: { attribute: false },
    second: { attribute: false },
    options: { attribute: false },
    drawn: { attribute: false },
  };
  drawn = 0;
  first: "quiet" | "failed" | "unreachable" | "loading" | "loaded" = "failed";
  second: "failed" | "loaded" = "failed";
  options: "failed" | "loaded" = "loaded";
  read: (screen: TwoPanelScreen) => Promise<unknown> = async () => {};

  override render() {
    return html`<h1>Bills</h1>
      ${
        this.options === "failed"
          ? html`<div data-options>
              ${firstReadNotice({ failed: "Could not load." }, copy, () => this.read(this))}
            </div>`
          : keyed(this.drawn, this.#sections())
      }`;
  }

  #sections() {
    return html`<div class="sections">
      ${
        this.second === "failed"
          ? html`<section data-panel="second">
              ${firstReadNotice({ failed: "Could not load corrections." }, copy, () => {})}
            </section>`
          : nothing
      }
      ${
        this.first === "failed" || this.first === "unreachable" || this.first === "quiet"
          ? html`<section data-panel="first">
              ${firstReadNotice(
                this.first === "failed" ? { failed: "Could not load bills." } : this.first,
                copy,
                () => this.read(this),
              )}
            </section>`
          : nothing
      }
    </div>`;
  }
}
customElements.define("test-two-panel-screen", TwoPanelScreen);

async function retryTwoPanels(
  read: TwoPanelScreen["read"],
  from: "[data-panel=first]" | "[data-options]" = "[data-panel=first]",
  first: TwoPanelScreen["first"] = "failed",
) {
  const screen = (await mount("<test-two-panel-screen></test-two-panel-screen>")) as TwoPanelScreen;
  if (from === "[data-options]") screen.options = "failed";
  screen.first = first;
  screen.read = read;
  await screen.updateComplete;
  screen.shadowRoot!.querySelector<HTMLElement>(`${from} [data-first-read-retry]`)!.focus();
  await userEvent.keyboard("{Enter}");
  return screen.shadowRoot!;
}

it("moves focus to the heading, not another panel's Try again, once the retried read loads", async () => {
  const root = await retryTwoPanels(async (screen) => {
    screen.first = "loaded";
  });
  await vi.waitFor(() => expect(root.activeElement).toBe(root.querySelector("h1")));
});

it("keeps focus on the same panel's Try again drawn again beside another failed panel", async () => {
  const root = await retryTwoPanels(async (screen) => {
    screen.first = "loading";
    await screen.updateComplete;
    screen.first = "failed";
  });
  await vi.waitFor(() =>
    expect(root.activeElement).toBe(
      root.querySelector("[data-panel=first] [data-first-read-retry]"),
    ),
  );
});

it("keeps focus on the same panel's Try again drawn again at another stage", async () => {
  const root = await retryTwoPanels(
    async (screen) => {
      screen.first = "loading";
      await screen.updateComplete;
      screen.first = "failed";
    },
    "[data-panel=first]",
    "unreachable",
  );
  await vi.waitFor(() =>
    expect(root.activeElement).toBe(
      root.querySelector("[data-panel=first] [data-first-read-retry]"),
    ),
  );
});

it("keeps focus on the same panel's Try again when every panel is drawn again", async () => {
  const root = await retryTwoPanels(async (screen) => {
    screen.drawn++;
  });
  await vi.waitFor(() =>
    expect(root.activeElement).toBe(
      root.querySelector("[data-panel=first] [data-first-read-retry]"),
    ),
  );
});

it("moves focus to the heading, not another panel drawn again, once the retried read loads", async () => {
  const root = await retryTwoPanels(async (screen) => {
    screen.first = "loaded";
    screen.drawn++;
  });
  await vi.waitFor(() => expect(root.activeElement).toBe(root.querySelector("h1")));
});

it("moves focus to the heading, not a failed panel the retried read brought in", async () => {
  const root = await retryTwoPanels(async (screen) => {
    screen.options = "loaded";
    screen.second = "loaded";
  }, "[data-options]");
  await vi.waitFor(() => expect(root.activeElement).toBe(root.querySelector("h1")));
});

it("prefers a till screen's top bar to an h1 drawn before it", async () => {
  const screen = await retryScreen("h1-then-top-bar", loads);
  const bar = screen.shadowRoot!.querySelector("wt-top-bar")!;
  await vi.waitFor(() =>
    expect(bar.shadowRoot!.activeElement).toBe(bar.shadowRoot!.querySelector("h2")),
  );
});

it("uses the replacement top bar returned when a retry replaces the loading screen", async () => {
  const screen = await retryScreen("h1", async (host) => {
    host.failed = false;
    host.chrome = "top-bar";
    await host.updateComplete;
    return host.shadowRoot!.querySelector("wt-top-bar");
  });
  const bar = screen.shadowRoot!.querySelector("wt-top-bar")!;
  await vi.waitFor(() => expect(bar.shadowRoot!.activeElement?.localName).toBe("h2"));
});

it("refocuses a redrawn retry inside a notice that stayed mounted", async () => {
  const root = await retryTwoPanels(async (screen) => {
    screen.first = "quiet";
    await screen.updateComplete;
    screen.first = "failed";
  });
  await vi.waitFor(() =>
    expect(root.activeElement).toBe(
      root.querySelector("[data-panel=first] [data-first-read-retry]"),
    ),
  );
});
