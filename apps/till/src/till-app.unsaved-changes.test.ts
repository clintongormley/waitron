import { describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page } from "vitest/browser";
import { leaveCoordinatorFor } from "@waitron/ui";
import { clockApp, clockState, signIn, working } from "../test/clock-app.js";
import { cleanupWidgets, openTillMore } from "./widgets/test-helpers.js";
import { t } from "./i18n/t.js";

it.each([
  { reply: "Keep editing", draftLeft: "Family visit", pinOpened: false },
  { reply: "Discard changes", draftLeft: "", pinOpened: true },
])(
  "asks about the draft before Change PIN and honours $reply",
  async ({ reply, draftLeft, pinOpened }) => {
    onTestFinished(cleanupWidgets);
    const { el } = await clockApp({ state: clockState("working", "in") });
    await signIn(el);
    await working(el);
    const shell = el.shadowRoot!.querySelector("till-shell")!;
    await openTillMore(shell, "you");
    let draft = "";
    const scope = leaveCoordinatorFor(shell)!.register({
      id: shell,
      current: () => draft,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => (draft = value),
    });
    draft = "Family visit";
    scope.changed();
    const change = page.getByRole("button", { name: t("visit.change_pin"), exact: true });
    await expect.element(change, { timeout: 1_000 }).toBeVisible();
    await change.click();
    await page.getByRole("button", { name: reply, exact: true }).click({ timeout: 1_000 });
    const pin = page.getByRole("heading", { name: t("visit.current_pin") });
    if (pinOpened) {
      await expect.element(pin, { timeout: 1_000 }).toBeVisible();
      await page.getByText(t("action.back"), { exact: true }).click({ timeout: 1_000 });
      await vi.waitFor(() => expect(change.query()?.matches(":focus")).toBe(true), {
        timeout: 1_000,
      });
    } else await expect.element(pin).not.toBeInTheDocument();
    expect(draft).toBe(draftLeft);
    expect(el.shadowRoot!.querySelector("till-lock-screen")).toBeNull();
  },
);

declare module "vitest/browser" {
  interface BrowserCommands {
    probeTillReload(
      scenario: "dirty-keep" | "dirty-discard" | "clean" | "reverted" | "saved",
      leave?: "reload" | "navigation" | "close",
    ): Promise<{
      dialogs: string[];
      reloaded: boolean;
      closed: boolean;
      href: string | null;
      note: string | null;
      savedNotes: string[];
    }>;
  }
}

describe("W69 activated native till reload", () => {
  it("rejecting the browser warning retains the staged absence request", async () => {
    const result = await commands.probeTillReload("dirty-keep");
    expect(result.dialogs).toEqual(["beforeunload"]);
    expect(result.reloaded).toBe(false);
    expect(result.note).toBe("Family visit");
    expect(result.savedNotes).toEqual([]);
  });

  it("accepting the browser warning reloads without submitting the staged request", async () => {
    const result = await commands.probeTillReload("dirty-discard");
    expect(result.dialogs).toEqual(["beforeunload"]);
    expect(result.reloaded).toBe(true);
    expect(result.note).toBeNull();
    expect(result.savedNotes).toEqual([]);
  });

  it.each(["clean", "reverted", "saved"] as const)(
    "%s schedule reloads without a browser warning",
    async (scenario) => {
      const result = await commands.probeTillReload(scenario);
      expect(result.dialogs).toEqual([]);
      expect(result.reloaded).toBe(true);
      expect(result.note).toBeNull();
      expect(result.savedNotes).toEqual(scenario === "saved" ? ["Family visit"] : []);
    },
  );
});

describe("W69 activated native till document leave", () => {
  it("rejecting cross-origin navigation retains the actual Schedule draft", async () => {
    const result = await commands.probeTillReload("dirty-keep", "navigation");
    expect(result.dialogs).toEqual(["beforeunload"]);
    expect(result.reloaded).toBe(false);
    expect(new URL(result.href!).pathname).toBe("/pos/tabs/counter/view/schedule");
    expect(result.note).toBe("Family visit");
    expect(result.savedNotes).toEqual([]);
  });

  it("accepting cross-origin navigation leaves without submitting the Schedule draft", async () => {
    const result = await commands.probeTillReload("dirty-discard", "navigation");
    expect(result.dialogs).toEqual(["beforeunload"]);
    expect(result.reloaded).toBe(true);
    expect(result.href).toBe("https://w69-destination.invalid/left");
    expect(result.note).toBeNull();
    expect(result.savedNotes).toEqual([]);
  });

  it("rejecting tab closing keeps the document and its Schedule input", async () => {
    const result = await commands.probeTillReload("dirty-keep", "close");
    expect(result.dialogs).toEqual(["beforeunload"]);
    expect(result.closed).toBe(false);
    expect(result.reloaded).toBe(false);
    expect(result.note).toBe("Family visit");
    expect(result.savedNotes).toEqual([]);
  });

  it("accepting tab closing closes without submitting the Schedule draft", async () => {
    const result = await commands.probeTillReload("dirty-discard", "close");
    expect(result.dialogs).toEqual(["beforeunload"]);
    expect(result.closed).toBe(true);
    expect(result.savedNotes).toEqual([]);
  });

  it.each(["clean", "reverted", "saved"] as const)(
    "%s Schedule permits cross-origin navigation without a warning",
    async (scenario) => {
      const result = await commands.probeTillReload(scenario, "navigation");
      expect(result.dialogs).toEqual([]);
      expect(result.href).toBe("https://w69-destination.invalid/left");
      expect(result.note).toBeNull();
      expect(result.savedNotes).toEqual(scenario === "saved" ? ["Family visit"] : []);
    },
  );

  it.each(["clean", "reverted", "saved"] as const)(
    "%s Schedule permits tab closing without a warning",
    async (scenario) => {
      const result = await commands.probeTillReload(scenario, "close");
      expect(result.dialogs).toEqual([]);
      expect(result.closed).toBe(true);
      expect(result.savedNotes).toEqual(scenario === "saved" ? ["Family visit"] : []);
    },
  );
});
