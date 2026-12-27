import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { RESET_BOX } from "@waitron/shared";
import { t } from "./i18n/t.js";

it("boots the recovery control, allows retry after a lost reply and keeps waiting during a slow restart", async () => {
  const host = document.createElement("setup-recovery-reset");
  host.lang = "en-GB";
  const main = document.body.appendChild(document.createElement("main"));
  main.innerHTML = "<p>Failed</p><form><button>Retry</button></form>";
  main.append(host);
  const listeners = new AbortController();
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation((type, listener, options) => {
    add(type, listener, {
      signal: listeners.signal,
      ...(typeof options === "boolean" ? { capture: options } : options),
    });
  });
  const post = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Disconnected"));
  vi.stubGlobal("fetch", post);
  try {
    await import("./main.js");
    const reset = page.getByRole("button", { name: RESET_BOX.en["servers.self_reset"] });
    await reset.click();
    await page.getByRole("textbox").fill(RESET_BOX.en["servers.self_reset_word"]);
    await reset.click();
    await expect
      .element(page.getByText(t("shell.connection.server_problem", host.lang)))
      .toBeVisible();
    await expect.element(reset).toBeEnabled();

    post.mockResolvedValueOnce(Response.json({ ok: true }, { status: 202 }));
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    let started = 0;
    post.mockImplementationOnce(async () => {
      started = performance.now();
      throw new TypeError("Disconnected");
    });
    await reset.click();
    await expect.element(page.getByRole("status")).toBeVisible();
    expect(host.querySelector("[role=status]")?.textContent).toContain(
      RESET_BOX.en["servers.self_reset_wait"],
    );
    expect(host.querySelector("a")).toBeNull();
    expect(main.querySelector(":scope > p, form")).toBeNull();
    // The visibility assertion can advance the clock after the first setup poll.
    await vi.advanceTimersByTimeAsync(59_999 - (performance.now() - started));
    expect(post.mock.calls.flat()).not.toContain("/recovery-api/status");
    const open = vi.fn((event: NavigateEvent) => event.preventDefault());
    navigation.addEventListener("navigate", open, { signal: listeners.signal });
    post.mockImplementation(async () => Response.json({ failures: 3 }));
    await vi.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledOnce();
    expect(host.textContent).toContain(RESET_BOX.en["servers.self_reset_timeout"]);
    expect(host.querySelector("a")).toBeNull();
  } finally {
    main.remove();
    listeners.abort();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
