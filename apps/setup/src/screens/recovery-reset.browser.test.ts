import "./recovery-reset.js";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { RECOVERY_RESET, RESET_BOX } from "@waitron/shared";
it.each([
  ["es-ES", "es"],
  ["ca-ES", "ca"],
  ["ca-ES-valencia", "va"],
  ["gl-ES", "gl"],
  ["eu-ES", "eu"],
] as const)("stops on Enter and submits the %s confirmation as reset", async (locale, lang) => {
  const host = document.createElement("setup-recovery-reset");
  host.lang = locale;
  host.setAttribute("back", "/?opened-from");
  document.body.append(host);
  const opened: string[] = [];
  const listening = new AbortController();
  const open = (event: NavigateEvent) => {
    event.preventDefault();
    opened.push(new URL(event.destination.url).search);
  };
  navigation.addEventListener("navigate", open, listening);
  const post = vi.fn(async () => Response.json({ reason: "full" }, { status: 409 }));
  vi.stubGlobal("fetch", post);
  try {
    const reset = page.getByRole("button", { name: RESET_BOX[lang]["servers.self_reset"] });
    const field = page.getByRole("textbox");
    const stop = page.getByRole("button", { name: RESET_BOX[lang]["servers.handover_stop"] });
    const focused = () => document.activeElement?.shadowRoot?.activeElement;
    await expect.element(stop, { timeout: 1500 }).toBeVisible();
    await expect.poll(focused, { timeout: 1500 }).toBe(stop.element());
    await expect.element(page.getByText("*", { exact: true }), { timeout: 1500 }).toBeVisible();
    expect(host.querySelector("h2")).toBeNull();
    await field.fill(RESET_BOX[lang]["servers.self_reset_word"]);
    const actions = host.querySelector("wt-form-actions")!.getBoundingClientRect();
    expect(stop.element().getBoundingClientRect().left).toBeCloseTo(actions.left);
    expect(reset.element().getBoundingClientRect().right).toBeCloseTo(actions.right);
    await userEvent.keyboard("{Enter}");
    expect(opened).toEqual(["?opened-from"]);
    await stop.click();
    expect(opened).toHaveLength(2);
    expect(post).not.toHaveBeenCalled();
    await field.fill("reset");
    await expect.element(reset).toBeDisabled();
    await field.fill(RESET_BOX[lang]["servers.self_reset_word"]);
    await reset.click();
    expect(post).toHaveBeenCalledWith(
      "/recovery-api/reset",
      expect.objectContaining({
        method: "POST",
        body: new URLSearchParams({ confirmation: "reset" }),
      }),
    );
    await expect.element(field).toHaveValue(RESET_BOX[lang]["servers.self_reset_word"]);
    await expect.element(reset).toBeEnabled();
    await expect
      .element(page.getByText(RECOVERY_RESET[lang].full), { timeout: 1500 })
      .toBeVisible();
  } finally {
    listening.abort();
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("leaves only the restart title, spinner and the theme menu of its page once the reset is accepted", async () => {
  // As `apps/server/src/start-failure-page.ts` draws it.
  document.body.innerHTML = `<main><header class="box-page-header">
    <div class="logo"></div>
    <div class="controls"><a href="/legal/declaration">ⓘ</a>
      <details class="menu theme-menu"><summary>Theme</summary></details>
      <nav class="box-languages"><details class="menu"><summary>EN</summary></details></nav>
    </div></header><h1>Reset this box</h1><setup-recovery-reset></setup-recovery-reset></main>`;
  const words = RESET_BOX.en;
  const accepted = Response.json({ ok: true }, { status: 202 });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error()).mockResolvedValueOnce(accepted));
  onTestFinished(() => (document.body.replaceChildren(), void vi.unstubAllGlobals()));
  const reset = page.getByRole("button", { name: words["servers.self_reset"] });
  await page.getByRole("textbox").fill(words["servers.self_reset_word"]);
  await reset.click();
  await expect.element(page.getByRole("heading", { name: "The box is restarting" })).toBeVisible();
  expect(document.activeElement).toBe(document.querySelector("h1"));
  expect(document.querySelectorAll("header :is(a, nav)")).toHaveLength(0);
  expect(document.querySelectorAll("header .theme-menu, h1")).toHaveLength(2);
});
