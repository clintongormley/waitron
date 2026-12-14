import { page } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { SetupCloudRestoreScreen } from "./cloud-restore-screen.js";
import "./cloud-restore-screen.js";

afterEach(cleanupWidgets);

const newest = {
  id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
  venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
  capturedAt: "2026-09-24T10:00:00.000Z",
  modules: { core: 1 },
};

/** The form's one message, which `wt-form-actions` draws in its own shadow root. */
async function bottomOf(el: HTMLElement): Promise<string> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}

describe.each(["light", "dark"] as const)("Cloud restore screen at phone width (%s)", (theme) => {
  it("renders an approved snapshot without horizontal overflow or axe violations", async () => {
    await page.viewport(375, 812);
    const { host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      {
        view: {
          requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
          code: "12345678",
          openCloudUrl:
            "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
          expiresAt: "2026-09-24T12:00:00.000Z",
          state: "approved",
          point: newest,
          points: [
            newest,
            {
              ...newest,
              id: "4008dcb0-52a9-4cec-aef8-7c6e37f64278",
              capturedAt: "2026-09-23T10:00:00.000Z",
            },
          ],
        },
      },
      theme,
    );
    expect(window.innerWidth).toBe(375);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    await expectNoA11yViolations(host);
  });

  it("has no axe violations with the field marked and the message above Restore", async () => {
    await page.viewport(375, 812);
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      {
        view: {
          requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
          code: "12345678",
          openCloudUrl:
            "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
          expiresAt: "2026-09-24T12:00:00.000Z",
          state: "approved",
          point: {
            id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
            venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
            capturedAt: "2026-09-24T10:00:00.000Z",
            modules: { core: 1 },
          },
        },
      },
      theme,
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
    expect(el.shadowRoot!.querySelector("#acknowledge-error")).not.toBeNull();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    await expectNoA11yViolations(host);
  });

  it("has no axe violations with pending, expired, busy, or error states", async () => {
    await page.viewport(375, 812);
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      { busy: true },
      theme,
    );
    await expectNoA11yViolations(host);
    el.busy = false;
    el.view = {
      requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "awaiting_owner",
    };
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.view = { ...el.view, state: "expired" };
    el.errorMessage = "Cloud recovery is unavailable. Try again.";
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("Cloud recovery is unavailable. Try again.");
    await expectNoA11yViolations(host);
  });

  it("has no axe violations while asking about the old server, before and after an unanswered restore", async () => {
    await page.viewport(375, 812);
    for (const live of [{ liveSince: "2026-09-23T11:58:00.000Z" }, { liveUnknown: true }]) {
      const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
        "setup-cloud-restore-screen",
        {
          view: {
            requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
            code: "12345678",
            openCloudUrl:
              "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
            expiresAt: "2026-09-24T12:00:00.000Z",
            state: "approved",
            point: {
              id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
              venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
              capturedAt: "2026-09-24T10:00:00.000Z",
              modules: { core: 1 },
            },
          },
          ...live,
        },
        theme,
      );
      expect(el.shadowRoot!.querySelector("[data-test=old-box-heading]")).not.toBeNull();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
      await expectNoA11yViolations(host);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("#old-box-gone-error")).not.toBeNull();
      expect(await bottomOf(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
      await expectNoA11yViolations(host);
      cleanupWidgets();
    }
  });

  it("has no axe violations with the server's refusal under the old-server tick box", async () => {
    await page.viewport(375, 812);
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      {
        view: {
          requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
          code: "12345678",
          openCloudUrl:
            "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
          expiresAt: "2026-09-24T12:00:00.000Z",
          state: "approved",
          point: {
            id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
            venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
            capturedAt: "2026-09-24T10:00:00.000Z",
            modules: { core: 1 },
          },
        },
        liveUnknown: true,
        errorMessage: "Your answer about the old box was not accepted.",
        invalidField: "oldBoxGone",
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("#old-box-gone-error")!.textContent).toBe(
      "Your answer about the old box was not accepted.",
    );
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    await expectNoA11yViolations(host);
  });
});
