import "./recovery-reset.js";
import { expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { RECOVERY_RESET, RESET_BOX } from "@waitron/shared";
it("stops on Enter and only submits the Spanish confirmation as reset", async () => {
  const host = document.createElement("setup-recovery-reset");
  host.lang = "es-ES";
  document.body.append(host);
  const post = vi.fn(async () => Response.json({ reason: "full" }, { status: 409 }));
  vi.stubGlobal("fetch", post);
  try {
    const reset = page.getByRole("button", { name: RESET_BOX.es["servers.self_reset"] });
    const field = page.getByRole("textbox");
    await reset.click({ timeout: 1500 });
    await expect.element(page.getByText("*", { exact: true }), { timeout: 1500 }).toBeVisible();
    await field.fill(RESET_BOX.es["servers.self_reset_word"]);
    await userEvent.keyboard("{Enter}");
    await expect.element(field).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    await reset.click();
    await field.fill("reset");
    await expect.element(reset).toBeDisabled();
    await field.fill(RESET_BOX.es["servers.self_reset_word"]);
    await reset.click();
    expect(post).toHaveBeenCalledWith(
      "/recovery-api/reset",
      expect.objectContaining({
        method: "POST",
        body: new URLSearchParams({ confirmation: "reset" }),
      }),
    );
    await expect.element(field).toHaveValue(RESET_BOX.es["servers.self_reset_word"]);
    await expect.element(reset).toBeEnabled();
    await expect.element(page.getByText(RECOVERY_RESET.es.full), { timeout: 1500 }).toBeVisible();
  } finally {
    host.remove();
    vi.unstubAllGlobals();
  }
});
