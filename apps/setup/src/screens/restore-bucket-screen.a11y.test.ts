import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkPreview,
  cleanupWidgets,
  enterBucket,
  expectNoA11yViolations,
  fakeFileRestoreApi,
  mountWidget,
  REVIEWED_BUCKET,
} from "../widgets/test-helpers.js";
import "./restore-bucket-screen.js";
import type { SetupRestoreBucketScreen } from "./restore-bucket-screen.js";

const LAST_WRITE = "2026-09-23T11:58:00.000Z";

afterEach(cleanupWidgets);

/** The form's one message, which `wt-form-actions` draws in its own shadow root. */
async function bottomOf(el: HTMLElement): Promise<string> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}

describe.each(["light", "dark"] as const)(
  "setup-restore-bucket-screen a11y (%s theme)",
  (theme) => {
    it("has no violations on the blank form", async () => {
      const { host } = await mountWidget<SetupRestoreBucketScreen>(
        "setup-restore-bucket-screen",
        {},
        theme,
      );
      await expectNoA11yViolations(host);
    });

    it("has no violations with the fields marked and the message above Review backup", async () => {
      const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
        "setup-restore-bucket-screen",
        {},
        theme,
      );
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=find]")!.click();
      await el.updateComplete;
      expect(await bottomOf(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
      await expectNoA11yViolations(host);
    });

    it.each([
      [
        "seen writing",
        { code: "restore.stream_source_live", params: { lastChangeAt: LAST_WRITE } },
      ],
      ["not checked", { code: "restore.stream_source_unchecked", params: { reason: "bucket" } }],
    ])(
      "has no violations while Review asks about an old box %s and after Back",
      async (_, refusal) => {
        const { api, previewBucketRestore } = fakeFileRestoreApi();
        previewBucketRestore.mockRejectedValueOnce(refusal);
        const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
          "setup-restore-bucket-screen",
          { api },
          theme,
        );
        await enterBucket(el);
        await el.updateComplete;
        const review = () => el.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!;
        review().click();
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector("[data-test=main]")).not.toBeNull(),
        );
        await expectNoA11yViolations(host);
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
        await el.updateComplete;
        expect(review()).not.toBeNull();
        await expectNoA11yViolations(host);
      },
    );

    it("has no violations with the server's refusal above Review", async () => {
      const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
        "setup-restore-bucket-screen",
        {
          request: {
            bucket: REVIEWED_BUCKET.bucket,
            masterKey: REVIEWED_BUCKET.masterKey,
            selectedSourceId: REVIEWED_BUCKET.selectedSourceId,
            oldBoxGone: true,
            venueConfirmed: null,
          },
          answered: { liveSince: LAST_WRITE, liveUnknown: false },
          errorMessage:
            "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.",
          invalidField: "oldBoxGone",
        },
        theme,
      );
      expect(await bottomOf(el)).toBe(
        "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.",
      );
      await expectNoA11yViolations(host);
    });

    it.each([
      ["check page", {}, true],
      ["page for a copy that cannot be restored", { nodeRecoveryKeyName: null }, false],
    ])(
      "has no violations on the %s Review opens in its place",
      async (_, overrides, restorable) => {
        const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
          "setup-restore-bucket-screen",
          { mainFor: null, api: fakeFileRestoreApi({ preview: checkPreview(overrides) }).api },
          theme,
        );
        await enterBucket(el);
        await el.updateComplete;
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
        const copy = el.shadowRoot!.querySelector("setup-recovery-copy")!;
        const check = () => copy.shadowRoot!.querySelector("setup-restore-check");
        await vi.waitFor(() => expect(check()).not.toBeNull());
        await check()!.updateComplete;
        expect(check()!.shadowRoot!.querySelector("[data-test=restore]") !== null).toBe(restorable);
        await expectNoA11yViolations(host);
      },
    );

    it("has no violations with a server error shown", async () => {
      const { el, host } = await mountWidget<SetupRestoreBucketScreen>(
        "setup-restore-bucket-screen",
        {
          errorMessage:
            "This box couldn't get this backup from the backup location. Check that this box is connected to the internet, then try again.",
        },
        theme,
      );
      expect(await bottomOf(el)).toContain("couldn't get this backup from the backup location");
      await expectNoA11yViolations(host);
    });
  },
);
