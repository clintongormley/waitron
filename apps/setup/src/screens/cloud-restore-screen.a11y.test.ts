import { EMPTY_REQUIRED } from "@waitron/ui";
import { page } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupWidgets,
  confirmCheckPage,
  expectNoA11yViolations,
  fakeFileRestoreApi,
  mountWidget,
  REVIEWED_CREDENTIALS,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import type { SetupCloudRestoreScreen } from "./cloud-restore-screen.js";
import "./cloud-restore-screen.js";

afterEach(cleanupWidgets);

const newest = {
  id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
  venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
  capturedAt: "2026-09-24T10:00:00.000Z",
  modules: { core: 1 },
};

const approved = {
  requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
  code: "12345678",
  openCloudUrl: "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
  expiresAt: "2026-09-24T12:00:00.000Z",
  state: "approved" as const,
  point: newest,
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

  it("has no axe violations with the field marked without a message", async () => {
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
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
    expect(el.shadowRoot!.querySelector("wt-master-key-input")!.error).toBe(EMPTY_REQUIRED);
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
    el.errorMessage =
      "This box couldn't complete this request to Waitron Cloud. Check that this box is connected to the internet, then try again.";
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(
      "This box couldn't complete this request to Waitron Cloud. Check that this box is connected to the internet, then try again.",
    );
    await expectNoA11yViolations(host);
  });

  it("has no axe violations on the check page asking about the old box, before and after choosing Main", async () => {
    await page.viewport(375, 812);
    for (const refusal of [
      {
        code: "restore.stream_source_live",
        params: { lastChangeAt: "2026-09-23T11:58:00.000Z" },
      },
      {
        code: "restore.stream_source_unchecked",
        params: { lastChangeAt: "2026-09-23T11:58:00.000Z", reason: "clock" },
      },
    ]) {
      const { api, checkRecoverySource } = fakeFileRestoreApi();
      checkRecoverySource.mockRejectedValueOnce(refusal);
      const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
        "setup-cloud-restore-screen",
        { api, view: approved },
        theme,
      );
      // Room at the sides for the check page's disclosure, which reaches past its column.
      host.style.paddingInline = "var(--wt-space-4)";
      await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
      await el.updateComplete;
      await confirmCheckPage(el);
      const check = () =>
        el
          .shadowRoot!.querySelector("setup-recovery-copy")!
          .shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check")!;
      const find = (selector: string) => check().shadowRoot!.querySelector<HTMLElement>(selector);
      await vi.waitFor(() => expect(find("[data-test=main]")).not.toBeNull());
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
      await expectNoA11yViolations(host);
      find("[data-test=main]")!.click();
      await check().updateComplete;
      expect(find("[data-test=restore]")).not.toBeNull();
      expect(await bottomOf(check())).toBe("");
      await expectNoA11yViolations(host);
      cleanupWidgets();
    }
  });

  it("has no axe violations with the server's refusal under the master key", async () => {
    await page.viewport(375, 812);
    const line = "This box didn't accept this master key. Check it, then try again.";
    const { el, host } = await mountWidget<SetupCloudRestoreScreen>(
      "setup-cloud-restore-screen",
      { view: approved, errorMessage: line, invalidField: "masterKey" },
      theme,
    );
    expect(el.shadowRoot!.querySelector("wt-master-key-input")!.error).toBe(line);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    await expectNoA11yViolations(host);
  });
});
