import { afterEach, expect, it, vi } from "vitest";
import { SetupApi } from "../api/client.js";
import {
  DRIVE_BACKUP,
  RESTORABLE_PREVIEW,
  cleanupWidgets,
  driveChoice,
  expectNoA11yViolations,
  mountWidget,
} from "../widgets/test-helpers.js";
import { SetupRecoveryCopy } from "./recovery-copy.js";
import { setLocale } from "../i18n/t.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
const copy = {
  sourceId: "selected-copy",
  fiscalSelection: RESTORABLE_PREVIEW.fiscalSelection,
  createdAt: "2026-10-01T08:00:00.000Z",
  environment: "preproduction",
  nodeId: "saved-node",
  nodeRecoveryKeyName: "Amber Hill",
  taxpayer: { legalName: "Saved venue", taxId: "89890001K" },
  venueName: "Saved venue",
};
it.each(["light", "dark"] as const)(
  "the selected-copy preview is accessible in %s in blank, loading, selected and refused states",
  async (theme) => {
    let complete!: (response: Response) => void;
    const api = new SetupApi(
      "",
      () =>
        new Promise<Response>((resolve) => {
          complete = resolve;
        }),
    );
    const { el, host } = await mountWidget<SetupRecoveryCopy>(
      "setup-recovery-copy",
      { api, mainFor: null },
      theme,
    );
    await expectNoA11yViolations(host);
    el.file = driveChoice(DRIVE_BACKUP);
    el.masterKey = "archive-key";
    await el.updateComplete;
    void el.review();
    await el.updateComplete;
    await expectNoA11yViolations(host);
    complete(new Response(JSON.stringify(copy)));
    const pageRoot = () => el.shadowRoot!.querySelector("setup-restore-check")?.shadowRoot;
    await vi.waitFor(() => expect(pageRoot()?.textContent).toContain("Amber Hill"));
    expect(pageRoot()!.querySelector("dl [data-test=mode]")!.textContent).toContain(
      "Preparation or demo",
    );
    await expectNoA11yViolations(host);
    void el.review();
    await el.updateComplete;
    complete(
      new Response(JSON.stringify({ error: { code: "restore.drive_file_unreadable" } }), {
        status: 409,
      }),
    );
    await vi.waitFor(() =>
      expect(el.reviewRefusal).toBe(
        "This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again.",
      ),
    );
    await expectNoA11yViolations(host);
  },
);
