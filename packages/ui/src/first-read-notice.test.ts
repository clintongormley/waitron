import { html, LitElement, nothing } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { baseStyles } from "./base-styles.js";
import "./components/wt-top-bar.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { cleanup, mount } from "./test-helpers.js";

afterEach(cleanup);

const copy = {
  waiting: "Waiting for the box…",
  unreachable: "Can't reach the box",
  retry: "Try again",
};

type Read = (screen: RetryScreen) => Promise<unknown>;

class RetryScreen extends LitElement {
  static override styles = [baseStyles, firstReadNoticeStyles];
  static override properties = {
    failed: { type: Boolean },
    chrome: { attribute: false },
  };
  failed = true;
  chrome: "h1" | "top-bar" | "h1-then-top-bar" = "h1";
  read: Read = async () => {};

  override render() {
    const panel = this.failed
      ? firstReadNotice({ failed: "Could not load tables." }, copy, () => this.read(this))
      : html`<p>Tables</p>`;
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
  screen.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  return screen;
}

const loads: Read = async (screen) => {
  screen.failed = false;
};

it("moves focus to a till screen's top bar heading once the retried read loads", async () => {
  const screen = await retryScreen("top-bar", loads);
  const bar = screen.shadowRoot!.querySelector("wt-top-bar")!;
  await vi.waitFor(() =>
    expect(bar.shadowRoot!.activeElement).toBe(bar.shadowRoot!.querySelector("h2")),
  );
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
