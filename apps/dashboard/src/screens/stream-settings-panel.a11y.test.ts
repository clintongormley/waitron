import { EMPTY_REQUIRED } from "@waitron/ui";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { StreamSettingsView } from "../api/backup-api.js";
import { t } from "../i18n/t.js";
import type { StreamSettingsPanel } from "./stream-settings-panel.js";
import "./stream-settings-panel.js";

afterEach(cleanupWidgets);

const OFF: StreamSettingsView = {
  isPrimary: true,
  configured: false,
  bucket: null,
  status: { state: "off" },
  recoveryKeySet: false,
  keyFingerprint: null,
  revision: null,
};
const PAUSED: StreamSettingsView = {
  ...OFF,
  configured: true,
  bucket: {
    endpoint: null,
    region: "eu-west-1",
    bucket: "venue-copy",
    prefix: "",
    accessKeyId: "AKIAEXAMPLE",
  },
  status: {
    state: "paused",
    generation: "gen-0-n-20260923T101500Z",
    lastConfirmedUploadAt: "2026-09-23T10:16:00.000Z",
    lagMs: 20 * 60_000,
    reason: "side_file_limit",
    stateSince: "2026-09-23T10:15:00.000Z",
    bucketProblem: { reason: "access_denied", since: "2026-09-23T10:15:00.000Z" },
  },
  recoveryKeySet: true,
  keyFingerprint: "ab12cd34",
};
const STREAMING: StreamSettingsView = {
  ...PAUSED,
  status: {
    state: "streaming",
    generation: "gen-0-n-20260923T101500Z",
    lastConfirmedUploadAt: "2026-09-23T10:16:00.000Z",
    lagMs: 3 * 60_000,
    reason: null,
    stateSince: "2026-09-23T10:15:00.000Z",
    bucketProblem: null,
  },
};

function stubApi(settings: StreamSettingsView, testPasses = false): DashboardApi {
  return {
    getStreamSettings: vi.fn().mockResolvedValue(settings),
    testStreamBucket: testPasses
      ? vi.fn().mockResolvedValue({ ok: true })
      : vi.fn().mockRejectedValue({
          code: "backup.stream_test_failed",
          params: { reason: "write_failed" },
        }),
    saveStreamSettings: vi.fn().mockRejectedValue({
      code: "backup.stream_config_unsafe",
      params: { field: "bucket" },
    }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
}

async function flush(el: StreamSettingsPanel): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

function type(el: StreamSettingsPanel, name: string, value: string): void {
  el.shadowRoot!.querySelector(`wt-input[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

function fillRequired(el: StreamSettingsPanel): void {
  for (const [name, value] of [
    ["bucket-region", "eu-west-1"],
    ["bucket-name", "Venue_Copy"],
    ["bucket-access-key-id", "AKIA"],
    ["bucket-secret-access-key", "secret"],
  ]) {
    type(el, name!, value!);
  }
}

function fieldError(el: StreamSettingsPanel, name: string): string {
  return (el.shadowRoot!.querySelector(`wt-input[name=${name}]`) as HTMLElement & { error: string })
    .error;
}

describe.each(["light", "dark"] as const)("stream-settings-panel a11y (%s theme)", (theme) => {
  async function mount(settings: StreamSettingsView, testPasses = false) {
    const mounted = await mountWidget<StreamSettingsPanel>(
      "dashboard-stream-settings",
      { api: stubApi(settings, testPasses) },
      theme,
    );
    await flush(mounted.el);
    return mounted;
  }

  it("explains a too-short key accessibly", async () => {
    const api = stubApi(OFF);
    api.saveStreamSettings = vi.fn().mockRejectedValue({ code: "backup.recovery_key_too_short" });
    const { el, host } = await mountWidget<StreamSettingsPanel>(
      "dashboard-stream-settings",
      { api },
      theme,
    );
    await flush(el);
    fillRequired(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await flush(el);
    const alert = await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!);
    expect(alert?.textContent?.trim()).toBe(t("stream.error.recovery_key_too_short"));
    await expectNoA11yViolations(host);
  });

  it("the empty form", async () => {
    const { host } = await mount(OFF);
    await expectNoA11yViolations(host);
  });

  it("the saved settings are incomplete", async () => {
    const { host } = await mount({ ...PAUSED, bucket: null });
    await expectNoA11yViolations(host);
  });

  it("the form after an invalid save, with the bottom message and field errors", async () => {
    const { el, host } = await mount(OFF);
    type(el, "bucket-prefix", "venue");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await flush(el);
    expect(fieldError(el, "bucket-name")).toBe(EMPTY_REQUIRED);
    await expectNoA11yViolations(host);
  });

  it("the form after the server refused the bucket name", async () => {
    const { el, host } = await mount(OFF);
    fillRequired(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await flush(el);
    expect(fieldError(el, "bucket-name")).toBe(t("stream.field.bucket_characters"));
    await expectNoA11yViolations(host);
  });

  it("a failed Test with its alert", async () => {
    const { el, host } = await mount(OFF);
    fillRequired(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=test]")!.click();
    await flush(el);
    expect(await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!)).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("configured and paused with a failing bucket check", async () => {
    const { el, host } = await mount(PAUSED);
    expect(el.shadowRoot!.querySelector("[data-test=bucket-problem]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("a refused Test's alert beside a failed read's", async () => {
    const { el, host } = await mount(OFF);
    fillRequired(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=test]")!.click();
    await flush(el);
    vi.mocked(el.api.getStreamSettings).mockRejectedValue({ code: "connection.failed" });
    el.api.liveData.invalidate([{ type: "backup_status" }]);
    await flush(el);
    expect(await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=read-failure]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("changing the bucket, with Cancel", async () => {
    const { el, host } = await mount(PAUSED);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-input[name=bucket-name]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=cancel]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("changing the bucket, with Save quiet and then ready", async () => {
    const { el, host } = await mount(PAUSED);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=change]")!.click();
    await flush(el);
    const save =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
    expect([save.variant, save.disabled]).toEqual(["secondary", true]);
    await expectNoA11yViolations(host);
    type(el, "bucket-secret-access-key", "secret");
    await flush(el);
    expect([save.variant, save.disabled]).toEqual(["primary", false]);
    await expectNoA11yViolations(host);
  });

  it("a passed Test, with the secret shown as plain text", async () => {
    const { el, host } = await mount(OFF, true);
    fillRequired(el);
    await el.updateComplete;
    const secret = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="bucket-secret-access-key"]',
    )!;
    await secret.updateComplete;
    secret.shadowRoot!.querySelector<HTMLElement>("wt-button")!.click();
    await secret.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=test]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=test-passed]")).not.toBeNull();
    expect(secret.shadowRoot!.querySelector("input")!.type).toBe("text");
    await expectNoA11yViolations(host);
  });

  it("a copy running normally, several minutes behind", async () => {
    const { host } = await mount(STREAMING);
    await expectNoA11yViolations(host);
  });

  it("Turn off waiting for its confirming tap", async () => {
    const { el, host } = await mount(STREAMING);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=turn-off]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=turn-off]")!.textContent!.trim()).toBe(
      t("stream.turn_off_confirm"),
    );
    await expectNoA11yViolations(host);
  });

  it("the not-primary sentence", async () => {
    const { host } = await mount({ ...OFF, isPrimary: false });
    await expectNoA11yViolations(host);
  });
});
