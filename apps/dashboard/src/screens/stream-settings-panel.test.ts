import { EMPTY_REQUIRED } from "@waitron/ui";
import { alert, CLOUD_ENDED, place, scheduled } from "../testing/backup-answers-fixture.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { LiveData } from "@waitron/dashboard-kit";
import { page } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { alertMessage } from "../i18n/alerts.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { StreamSettingsView, StreamStatusView } from "../api/backup-api.js";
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
const STREAMING = {
  state: "streaming",
  generation: "gen-0-n-20260923T101500Z",
  reason: null,
  stateSince: "2026-09-23T10:15:30.000Z",
  bucketProblem: null,
  lastConfirmedUploadAt: "2026-09-23T10:16:00.000Z",
  lagMs: 0,
} as const;
const ON: StreamSettingsView = {
  isPrimary: true,
  configured: true,
  bucket: {
    endpoint: null,
    region: "eu-west-1",
    bucket: "venue-copy",
    prefix: "",
    accessKeyId: "AKIAEXAMPLE",
  },
  status: STREAMING,
  recoveryKeySet: true,
  keyFingerprint: "ab12cd34",
  revision: "0123456789abcdef",
};

function stubApi(overrides: Partial<DashboardApi> = {}, settings = OFF): DashboardApi {
  const getStreamSettings = vi.fn().mockResolvedValue(settings);
  return {
    getStreamSettings,
    // As on the server, a later read of the settings answers what Save or Turn off returned.
    saveStreamSettings: vi.fn(() => {
      getStreamSettings.mockResolvedValue(ON);
      return Promise.resolve(ON);
    }),
    testStreamBucket: vi.fn().mockResolvedValue({ ok: true }),
    turnOffStream: vi.fn(() => {
      getStreamSettings.mockResolvedValue(OFF);
      return Promise.resolve(OFF);
    }),
    liveData: new LiveData(),
    ...overrides,
  } as unknown as DashboardApi;
}

/** What a later automatic read of the settings brings: the box's settings as they now are. */
async function refresh(
  el: StreamSettingsPanel,
  api: DashboardApi,
  next: StreamSettingsView | { code: string },
): Promise<void> {
  if ("code" in next) vi.mocked(api.getStreamSettings).mockRejectedValue(next);
  else vi.mocked(api.getStreamSettings).mockResolvedValue(next);
  api.liveData.invalidate([{ type: "backup_status" }]);
  await flush(el);
}

function withStatus(status: StreamStatusView): StreamSettingsView {
  return { ...ON, status };
}

async function flush(el: StreamSettingsPanel): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

async function mount(api: DashboardApi, props: Partial<StreamSettingsPanel> = {}) {
  const mounted = await mountWidget<StreamSettingsPanel>("dashboard-stream-settings", {
    api,
    ...props,
  });
  await flush(mounted.el);
  return mounted;
}

const q = (el: StreamSettingsPanel, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const field = (el: StreamSettingsPanel, name: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`wt-input[name=${name}]`)!;
function text(el: StreamSettingsPanel, sel: string) {
  const node = q(el, sel);
  const age = node?.querySelector("wt-relative-time");
  if (age) return age.shadowRoot?.querySelector("time")?.textContent;
  const reason = node?.querySelector(".fault > span");
  if (reason && !node?.matches("wt-menu-row")) return reason.textContent?.trim();
  return node?.matches("wt-menu-row")
    ? node.shadowRoot?.querySelector(".value")?.textContent?.trim()
    : node?.textContent?.trim();
}
function formRefusal(el: StreamSettingsPanel) {
  return formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!);
}
async function bottomOf(el: StreamSettingsPanel): Promise<string> {
  return (await formRefusal(el))?.textContent?.trim() ?? "";
}
const disabled = (el: StreamSettingsPanel, button: string) =>
  q(el, `[data-test=${button}]`)!.hasAttribute("disabled");
const focusedName = (el: StreamSettingsPanel) =>
  el.shadowRoot!.activeElement?.getAttribute("name") ?? null;

function type(el: StreamSettingsPanel, name: string, value: string): void {
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

function fillRequired(el: StreamSettingsPanel): void {
  type(el, "bucket-region", "eu-west-1");
  type(el, "bucket-name", "venue-copy");
  type(el, "bucket-access-key-id", "AKIAEXAMPLE");
  type(el, "bucket-secret-access-key", "not-a-real-secret-0123456789");
}

async function press(el: StreamSettingsPanel, button: string): Promise<void> {
  q(el, `[data-test=${button}]`)!.click();
  await flush(el);
}

describe("stream-settings-panel: the bucket form", () => {
  it.each([
    ["en-GB", "The saved backup location settings are incomplete."],
    ["es-ES", "Los ajustes guardados de la ubicación de la copia de seguridad están incompletos."],
  ] as const)("explains incomplete settings and offers repair in %s", async (locale, message) => {
    const before = currentLocale();
    setLocale(locale);
    try {
      const broken: StreamSettingsView = {
        ...ON,
        bucket: null,
        status: { state: "off", reason: "start_failed", stateSince: "2026-09-23T10:15:30.000Z" },
      };
      const { el } = await mount(stubApi({}, broken));
      expect(text(el, "[data-test=settings-incomplete]")).toBe(message);
      expect(q(el, "[data-test=change]")).not.toBeNull();
      expect(q(el, "[data-test=turn-off]")).not.toBeNull();
      await press(el, "change");
      expect(field(el, "bucket-name").value).toBe("");
    } finally {
      setLocale(before);
    }
  });

  it("offers the bucket form with every field named and the required ones marked", async () => {
    const { el } = await mount(stubApi());
    const inputs = [...el.shadowRoot!.querySelectorAll("wt-input")];
    expect(inputs.map((i) => i.getAttribute("name"))).toEqual([
      "bucket-endpoint",
      "bucket-region",
      "bucket-name",
      "bucket-prefix",
      "bucket-access-key-id",
      "bucket-secret-access-key",
    ]);
    const required = inputs
      .filter((i) => (i as HTMLElement & { required: boolean }).required)
      .map((i) => i.getAttribute("name"));
    expect(required).toEqual([
      "bucket-region",
      "bucket-name",
      "bucket-access-key-id",
      "bucket-secret-access-key",
    ]);
  });

  it("turns off autocorrect, the capital first letter and spellcheck on every bucket setting", async () => {
    const { el } = await mount(stubApi());
    const inputs = [...el.shadowRoot!.querySelectorAll("wt-input")] as (HTMLElement & {
      updateComplete: Promise<unknown>;
    })[];
    expect(inputs).toHaveLength(6);
    for (const field of inputs) {
      await field.updateComplete;
      const input = field.shadowRoot!.querySelector("input")!;
      expect(
        ["autocapitalize", "autocorrect", "spellcheck"].map((name) => input.getAttribute(name)),
      ).toEqual(["none", "off", "false"]);
    }
  });

  it("explains every missing field beside it, focuses the first, and sends nothing", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    type(el, "bucket-prefix", "venue");
    await press(el, "save");
    expect(api.saveStreamSettings).not.toHaveBeenCalled();
    expect(
      ["bucket-region", "bucket-name", "bucket-access-key-id", "bucket-secret-access-key"].map(
        (name) => field(el, name).error,
      ),
    ).toEqual([EMPTY_REQUIRED, EMPTY_REQUIRED, EMPTY_REQUIRED, EMPTY_REQUIRED]);
    expect(await bottomOf(el)).toBe("");
    expect(disabled(el, "save")).toBe(true);
    expect(q(el, "wt-form-error-summary")).toBeNull();
    expect(field(el, "bucket-region").error).toBe(EMPTY_REQUIRED);
    expect(field(el, "bucket-endpoint").error).toBe("");
    expect(focusedName(el)).toBe("bucket-region");
  });

  it("refuses an endpoint that is not a web address, beside the field", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    fillRequired(el);
    type(el, "bucket-endpoint", "s3.example.net");
    await press(el, "save");
    expect(api.saveStreamSettings).not.toHaveBeenCalled();
    expect(field(el, "bucket-endpoint").error).toBe(t("stream.form.endpoint_invalid"));
    expect(focusedName(el)).toBe("bucket-endpoint");
  });

  it.each(["https://user:secret@s3.example.net", "https://s3.example.net?"])(
    "refuses %s beside the field, as the server would, and sends nothing",
    async (endpoint) => {
      const api = stubApi();
      const { el } = await mount(api);
      fillRequired(el);
      type(el, "bucket-endpoint", endpoint);
      await press(el, "test");
      await press(el, "save");
      expect(api.testStreamBucket).not.toHaveBeenCalled();
      expect(api.saveStreamSettings).not.toHaveBeenCalled();
      expect(field(el, "bucket-endpoint").error).toBe(t("stream.form.endpoint_invalid"));
      expect(await bottomOf(el)).toBe("");
      expect(focusedName(el)).toBe("bucket-endpoint");
    },
  );

  it("accepts an address whose scheme is in capitals, as the server does", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    fillRequired(el);
    type(el, "bucket-endpoint", "HTTPS://s3.example.net");
    await press(el, "test");
    expect(field(el, "bucket-endpoint").error).toBe("");
    expect(api.testStreamBucket).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "HTTPS://s3.example.net" }),
    );
  });

  it("accepts an address with a port and a path", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    fillRequired(el);
    type(el, "bucket-endpoint", "https://s3.example.net:9000/path");
    await press(el, "test");
    expect(field(el, "bucket-endpoint").error).toBe("");
    expect(api.testStreamBucket).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "https://s3.example.net:9000/path" }),
    );
  });

  it("Test sends the typed bucket and says it passed", async () => {
    const previous = currentLocale();
    setLocale("en-GB");
    onTestFinished(() => setLocale(previous));
    const api = stubApi();
    const { el } = await mount(api);
    fillRequired(el);
    type(el, "bucket-endpoint", " https://s3.example.net ");
    await press(el, "test");
    expect(api.testStreamBucket).toHaveBeenCalledWith({
      endpoint: "https://s3.example.net",
      region: "eu-west-1",
      bucket: "venue-copy",
      prefix: "",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "not-a-real-secret-0123456789",
    });
    expect(text(el, "[data-test=test-passed]")).toBe(
      "Your backup location passed the access, safe-write and encryption checks.",
    );
    expect(text(el, "[data-test=test-passed]")).toBe(t("stream.form.test_passed"));
  });

  it("Test checks the fields first, as Save does", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await press(el, "test");
    expect(api.testStreamBucket).not.toHaveBeenCalled();
    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement & { error: string }>("wt-input")].filter(
        (input) => input.error !== "",
      ),
    ).toHaveLength(4);
    expect(await bottomOf(el)).toBe("");
  });

  it.each(["en-GB", "es-ES"] as const)(
    "Save explains customer-key refusals in %s and leaves the draft usable",
    async (locale) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        for (const reason of ["encryption_unavailable", "encryption_ignored"] as const) {
          const api = stubApi({
            saveStreamSettings: vi.fn().mockRejectedValue({
              code: "backup.stream_test_failed",
              params: { reason },
              status: 422,
            }),
          });
          const { el } = await mount(api);
          expect(q(el, "[data-test=encryption-setting]")).not.toBeNull();
          expect(text(el, "[data-test=encryption-setting]")).toBe(
            t("stream.form.encryption_setting"),
          );
          fillRequired(el);
          await press(el, "save");
          const message = await bottomOf(el);
          expect(message).toContain(t(`stream.probe.${reason}`));
          expect(message).not.toContain(reason);
          expect(field(el, "bucket-name").value).toBe("venue-copy");
          expect(disabled(el, "save")).toBe(false);
        }
      } finally {
        setLocale(previous);
      }
    },
  );

  it.each(["create_only_ignored", "batch_delete_refused", "encryption_blocked"] as const)(
    "a failed Test shows the localised refusal and the failed check, %s, in words",
    async (reason) => {
      const api = stubApi({
        testStreamBucket: vi.fn().mockRejectedValue({
          code: "backup.stream_test_failed",
          params: { reason },
          status: 422,
        }),
      });
      const { el } = await mount(api);
      fillRequired(el);
      await press(el, "test");
      const alert = (await formRefusal(el))!;
      expect(alert.textContent).toContain(codeMessage("backup.stream_test_failed"));
      expect(alert.textContent).toContain(t(`stream.probe.${reason}`));
      expect(alert.textContent).not.toContain(reason);
      expect(q(el, "[data-test=test-passed]")).toBeNull();
    },
  );

  it("a failed Test with a check it has no sentence for shows the refusal alone, never the reason's text", async () => {
    const api = stubApi({
      testStreamBucket: vi.fn().mockRejectedValue({
        code: "backup.stream_test_failed",
        params: { reason: "<b>made_up</b>" },
      }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "test");
    expect(await bottomOf(el)).toBe(codeMessage("backup.stream_test_failed"));
    const alert = (await formRefusal(el))!;
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      q(el, "[data-test=test]")!.getBoundingClientRect().top,
    );
  });

  it("puts a refused bucket name beside the bucket field, focuses it and leaves Save working", async () => {
    const api = stubApi({
      saveStreamSettings: vi.fn().mockRejectedValue({
        code: "backup.stream_config_unsafe",
        params: { field: "bucket" },
      }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    expect(field(el, "bucket-name").error).toBe(t("stream.field.bucket_characters"));
    expect(await bottomOf(el)).toBe("");
    expect(disabled(el, "save")).toBe(false);
    expect(disabled(el, "test")).toBe(false);
    expect(focusedName(el)).toBe("bucket-name");
    expect(q(el, "p[role=alert]")).toBeNull();
    // What was typed stays, so the owner can correct it.
    expect(field(el, "bucket-name").value).toBe("venue-copy");
  });

  it.each([
    ["backup.stream_config_unsafe", "prefix", "bucket-prefix", "stream.field.prefix_folders"],
    [
      "backup.stream_config_unsafe",
      "accessKeyId",
      "bucket-access-key-id",
      "stream.field.key_characters",
    ],
    [
      "backup.stream_config_unsafe",
      "secretAccessKey",
      "bucket-secret-access-key",
      "stream.field.key_characters",
    ],
    ["backup.stream_config_unsafe", "region", "bucket-region", "stream.field.check"],
    ["backup.request_invalid", "prefix", "bucket-prefix", "stream.field.check"],
    ["backup.request_invalid", "endpoint", "bucket-endpoint", "stream.form.endpoint_invalid"],
  ] as const)("puts %s naming %s beside its field", async (code, named, name, key) => {
    const api = stubApi({
      testStreamBucket: vi.fn().mockRejectedValue({ code, params: { field: named } }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "test");
    expect(field(el, name).error).toBe(t(key as StringKey));
    expect(focusedName(el)).toBe(name);
    expect(disabled(el, "test")).toBe(false);
    expect(disabled(el, "save")).toBe(false);
  });

  it("shows a refusal naming something the form does not hold as one alert, with no field marked", async () => {
    const api = stubApi({
      saveStreamSettings: vi.fn().mockRejectedValue({
        code: "backup.stream_config_unsafe",
        params: { field: "replicaUrl" },
      }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    expect(await bottomOf(el)).toBe(codeMessage("backup.stream_config_unsafe"));
    expect(q(el, "[role=alert]")).toBeNull();
    expect(disabled(el, "save")).toBe(false);
    expect(field(el, "bucket-name").error).toBe("");
  });

  it.each([
    [
      "en-GB",
      "This venue already has a spare box. The venue can copy its data to only one place at a time.",
    ],
    [
      "es-ES",
      "Este local ya tiene un servidor de reserva. Solo se pueden copiar los datos a un sitio a la vez.",
    ],
  ] as const)(
    "explains in %s why a paired spare prevents Test and Save, and leaves Save working",
    async (locale, message) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({
          testStreamBucket: vi
            .fn()
            .mockRejectedValue({ code: "backup.spare_stream_active", params: {}, status: 409 }),
          saveStreamSettings: vi
            .fn()
            .mockRejectedValue({ code: "backup.spare_stream_active", params: {}, status: 409 }),
        });
        const { el } = await mount(api);
        fillRequired(el);
        await press(el, "test");
        expect(await bottomOf(el)).toBe(message);
        await press(el, "save");
        expect(await bottomOf(el)).toBe(message);
        expect(disabled(el, "save")).toBe(false);
      } finally {
        setLocale(previous);
      }
    },
  );

  it("sends the corrected value once a refused field is fixed", async () => {
    const api = stubApi();
    const save = vi
      .mocked(api.saveStreamSettings)
      .mockRejectedValueOnce({ code: "backup.stream_config_unsafe", params: { field: "bucket" } });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    type(el, "bucket-name", "venue.copy");
    await press(el, "save");
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ bucket: "venue.copy" }));
    expect(q(el, "[data-test=change]")).not.toBeNull();
  });

  it("submits Save when Enter is pressed in a field", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    fillRequired(el);
    await el.updateComplete;
    const input = field(el, "bucket-region").shadowRoot!.querySelector("input")!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    await flush(el);
    expect(api.saveStreamSettings).toHaveBeenCalledOnce();
  });

  it("shows and hides the secret access key", async () => {
    const { el } = await mount(stubApi());
    const secret = field(el, "bucket-secret-access-key");
    const native = secret.shadowRoot!.querySelector("input")!;
    const reveal = secret.shadowRoot!.querySelector<HTMLElement>("wt-button")!;
    expect(native.type).toBe("password");
    reveal.click();
    await secret.updateComplete;
    expect(native.type).toBe("text");
    expect(reveal.getAttribute("aria-label")).toBe(t("stream.form.hide_secret"));
    expect(reveal.textContent!.trim()).toBe("");
    reveal.click();
    await secret.updateComplete;
    expect(native.type).toBe("password");
  });

  it("takes back the passed message once a field is changed after Test", async () => {
    const { el } = await mount(stubApi());
    fillRequired(el);
    await press(el, "test");
    expect(q(el, "[data-test=test-passed]")).not.toBeNull();
    type(el, "bucket-name", "another-bucket");
    await flush(el);
    expect(q(el, "[data-test=test-passed]")).toBeNull();
  });

  it.each([
    ["changed", "untested-bucket", false],
    ["retyped with the same value", "venue-copy", true],
  ] as const)(
    "says Test passed only for the settings it tested, when a field is %s while Test runs",
    async (_n, bucket, passed) => {
      let finish!: (value: { ok: true }) => void;
      const api = stubApi({
        testStreamBucket: vi.fn(() => new Promise<{ ok: true }>((r) => (finish = r))),
      });
      const { el } = await mount(api);
      fillRequired(el);
      await press(el, "test");
      type(el, "bucket-name", bucket);
      await flush(el);
      finish({ ok: true });
      await flush(el);
      expect(q(el, "[data-test=test-passed]") !== null).toBe(passed);
    },
  );

  it("says nothing about errors before the first submission, and Save works", async () => {
    const { el } = await mount(stubApi());
    type(el, "bucket-region", "eu-west-1");
    type(el, "bucket-region", "");
    type(el, "bucket-endpoint", "s3.example.net");
    await flush(el);
    expect(field(el, "bucket-region").error).toBe("");
    expect(field(el, "bucket-endpoint").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(disabled(el, "save")).toBe(false);
    expect(disabled(el, "test")).toBe(false);
  });

  it("re-checks every change after a failed submission, and Save works again once all are fixed", async () => {
    const { el } = await mount(stubApi());
    type(el, "bucket-prefix", "venue");
    await press(el, "save");
    type(el, "bucket-region", "eu-west-1");
    await flush(el);
    expect(field(el, "bucket-region").error).toBe("");
    expect(field(el, "bucket-name").error).toBe(EMPTY_REQUIRED);
    expect(disabled(el, "save")).toBe(true);
    expect(disabled(el, "test")).toBe(true);

    type(el, "bucket-region", " ");
    await flush(el);
    expect(field(el, "bucket-region").error).toBe(EMPTY_REQUIRED);

    fillRequired(el);
    await flush(el);
    expect(field(el, "bucket-region").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(disabled(el, "save")).toBe(false);
    expect(disabled(el, "test")).toBe(false);
  });

  it("keeps a refused field's message, with Save working, until that field changes", async () => {
    const api = stubApi({
      saveStreamSettings: vi.fn().mockRejectedValue({
        code: "backup.stream_config_unsafe",
        params: { field: "bucket" },
      }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    expect(disabled(el, "save")).toBe(false);

    type(el, "bucket-region", "eu-west-2");
    await flush(el);
    expect(field(el, "bucket-name").error).toBe(t("stream.field.bucket_characters"));
    expect(disabled(el, "save")).toBe(false);

    type(el, "bucket-name", "venue.copy");
    await flush(el);
    expect(field(el, "bucket-name").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(disabled(el, "save")).toBe(false);

    await press(el, "save");
    expect(field(el, "bucket-name").error).toBe(t("stream.field.bucket_characters"));
    expect(await bottomOf(el)).toBe("");
    expect(focusedName(el)).toBe("bucket-name");
  });

  it("leaves Save working after a refusal that names no field", async () => {
    const api = stubApi({
      saveStreamSettings: vi.fn().mockRejectedValue({ code: "backup.not_primary" }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    expect(disabled(el, "save")).toBe(false);
    await press(el, "save");
    expect(api.saveStreamSettings).toHaveBeenCalledTimes(2);
  });

  it("starts again when the form is cancelled and reopened: no messages and Save working", async () => {
    const { el } = await mount(stubApi(), {});
    await refresh(el, el.api, ON);
    await press(el, "change");
    type(el, "bucket-region", "");
    await press(el, "save");
    expect(field(el, "bucket-region").error).toBe(EMPTY_REQUIRED);
    await press(el, "cancel");
    await press(el, "change");
    type(el, "bucket-region", "");
    await flush(el);
    expect(field(el, "bucket-region").error).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(disabled(el, "save")).toBe(false);
  });

  it("asks a password manager for a new secret, never a saved one", async () => {
    const { el } = await mount(stubApi());
    const inner = field(el, "bucket-secret-access-key").shadowRoot!.querySelector("input")!;
    expect(inner.autocomplete).toBe("new-password");
  });
});

describe("stream-settings-panel: once set up", () => {
  it.each([true, false])(
    "shows a stopped copy's time only when known (known: %s)",
    async (known) => {
      vi.setSystemTime(new Date("2026-09-23T12:00:00Z"));
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const { el } = await mount(
        stubApi(
          {},
          withStatus({
            state: "off",
            reason: "start_failed",
            stateSince: STREAMING.stateSince,
            ...(known ? { lastConfirmedUploadAt: STREAMING.lastConfirmedUploadAt } : {}),
          }),
        ),
      );
      expect(text(el, "[data-test=stream-last]")).toBe(known ? "1 h 44 min ago" : undefined);
      expect(q(el, "[data-test=stream-lag]")).toBeNull();
      expect(text(el, "wt-lozenge")).toBe("Stopped");
      expect(text(el, "[data-test=stream-state]")).toContain(
        "New changes aren't being saved to your backup location.",
      );
      expect(q(el, "[data-test=restart]")).not.toBeNull();
    },
  );

  it("names the spare when a stopped copy has no confirmed time but reports waiting changes", async () => {
    const { el } = await mount(
      stubApi(
        {},
        withStatus({
          ...STREAMING,
          state: "refused",
          reason: "pointer_missing",
          toSpare: true,
          lagMs: 90 * 60_000,
          lastConfirmedUploadAt: null,
        }),
      ),
    );
    expect(text(el, "[data-test=stream-state]")).toContain(
      "New changes aren't being saved to the spare box.",
    );
    expect(q(el, "[data-test=stream-last]")).toBeNull();
    expect(q(el, "[data-test=stream-lag]")).toBeNull();
  });

  it("keeps the confirmed copy and Cancel when a replacement location fails its test", async () => {
    const api = stubApi(
      {
        testStreamBucket: vi.fn().mockRejectedValue({
          code: "backup.stream_test_failed",
          params: { reason: "access_denied" },
        }),
      },
      ON,
    );
    const { el } = await mount(api);
    expect(text(el, "[data-test=location]")).toBe("venue-copy");
    expect(text(el, "[data-test=change]")).toBe("Change location");
    const last = text(el, "[data-test=stream-last]");
    expect(last).toBeTruthy();
    await press(el, "change");
    expect(focusedName(el)).toBe("bucket-endpoint");
    expect(text(el, "h2")).toBe(t("backup.destination.title"));
    type(el, "bucket-name", "new-copy");
    type(el, "bucket-secret-access-key", "example-secret");
    await press(el, "test");
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=test]"));
    expect(await bottomOf(el)).toContain(t("stream.probe.access_denied"));
    expect(text(el, "[data-test=stream-last]")).toBe(last);
    expect(field(el, "bucket-name").value).toBe("new-copy");
    await press(el, "cancel");
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=change]"));
    expect(text(el, "[data-test=location]")).toBe("venue-copy");
  });

  it("keeps a refused Turn off beside Turn off even when restart is offered", async () => {
    const { el } = await mount(
      stubApi(
        {
          turnOffStream: vi.fn().mockRejectedValue({ code: "backup.reload_in_progress" }),
        },
        withStatus({ ...STREAMING, state: "off", reason: "start_failed" }),
      ),
    );
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=turn-off]"));
    const error = q(el, "[data-error][role=alert]")!.getBoundingClientRect();
    expect(error.top).toBeGreaterThan(q(el, "[data-test=change]")!.getBoundingClientRect().bottom);
    expect(error.bottom).toBeLessThan(q(el, "[data-test=turn-off]")!.getBoundingClientRect().top);
  });

  it("lets you cancel turning off without stopping the copy", async () => {
    const api = stubApi({}, ON);
    const { el } = await mount(api);
    await press(el, "turn-off");
    expect(text(el, "[data-test=turn-off-cancel]")).toBe(t("backup.turn_off.cancel"));
    q(el, "[data-test=turn-off-cancel]")!.focus();
    await press(el, "turn-off-cancel");
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=turn-off]"));
    await press(el, "turn-off");
    expect(api.turnOffStream).not.toHaveBeenCalled();
    expect(text(el, "[data-test=turn-off]")).toBe(t("stream.turn_off_confirm"));
  });

  it("keeps no secret after Save: Change opens with it blank and the other fields from the server's answer", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    expect(api.saveStreamSettings).toHaveBeenCalled();
    await press(el, "change");
    expect(field(el, "bucket-secret-access-key").value).toBe("");
    expect(field(el, "bucket-region").value).toBe("eu-west-1");
  });

  it("keeps a confirmed copy in the past when the device clock is behind", async () => {
    vi.setSystemTime(new Date("2026-09-23T10:15:55Z"));
    onTestFinished(() => void vi.useRealTimers());
    const { el } = await mount(stubApi({}, ON));
    expect.soft(text(el, "[data-test=stream-last]")).toBe("0 min ago");
    const age = q(el, "[data-test=stream-last] wt-relative-time")!;
    expect(getComputedStyle(age).fontWeight).toBe("600");
  });

  it.each([
    ["en-GB", "2 min ago"],
    ["es-ES", "hace 2 min"],
  ])("shows how current the copy is in %s", async (locale, label) => {
    const previous = currentLocale();
    vi.setSystemTime(new Date("2026-09-23T10:18:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
      setLocale(previous);
    });
    setLocale(locale);
    const { el } = await mount(stubApi({}, ON));
    expect(text(el, "[data-test=stream-state]")).toBe(t("stream.state.streaming"));
    expect(text(el, "[data-test=stream-lag]")).toBe(t("stream.status.lag_none"));
    expect(text(el, "[data-test=stream-last]")).toBe(label);
    expect(q(el, "[data-test=stream-state]")!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    expect(q(el, "wt-lozenge")).toBeNull();
  });

  it.each([
    [17 * 60_000, t("stream.status.lag_minutes").replace("{minutes}", "17")],
    [30_000, t("stream.status.lag_under_minute")],
  ])("reports %i ms of waiting changes as %s", async (lagMs, shown) => {
    const { el } = await mount(stubApi({}, withStatus({ ...STREAMING, lagMs })));
    expect(text(el, "[data-test=stream-lag]")).toBe(shown);
  });

  it.each([
    { ...STREAMING, state: "opening", lastConfirmedUploadAt: null },
    { ...STREAMING, lastConfirmedUploadAt: null },
    { state: "off", reason: "first_start_pending", stateSince: "x" },
  ] as const)("says Starting without guessing the last copy ($state)", async (value) => {
    const { el } = await mount(stubApi({}, withStatus(value)));
    expect(text(el, "[data-test=stream-state]")).toBe(t("stream.state.opening"));
    expect(q(el, "[data-test=stream-last], [data-test=stream-lag]")).toBeNull();
  });

  it.each([
    ON,
    withStatus({ ...STREAMING, state: "opening", lastConfirmedUploadAt: null, lagMs: 22 * 60_000 }),
  ])(
    "uses the current Behind alert and removes it when cleared ($status.state)",
    async (stream) => {
      const { el } = await mount(stubApi({}, stream), {
        behind: alert("backup.stream_behind", { minutes: 22 }),
      });
      expect(text(el, "wt-lozenge")).toBe("Behind");
      expect(text(el, "[data-test=stream-state]")).toBe(t("backup.fault.stream_behind.reason"));
      el.behind = undefined;
      await flush(el);
      expect(q(el, "wt-lozenge")).toBeNull();
    },
  );

  it("names Waitron Cloud under the last confirmed time when its copy pauses", async () => {
    const { el } = await mount(
      stubApi(
        {},
        withStatus({ ...STREAMING, toCloud: true, state: "paused", reason: "side_file_limit" }),
      ),
    );
    expect(text(el, "[data-test=stream-last] [slot=below]")).toContain("Waitron Cloud");
  });

  it("explains a paused copy under the confirmed time", async () => {
    const { el } = await mount(
      stubApi({}, withStatus({ ...STREAMING, state: "paused", reason: "side_file_limit" })),
    );
    expect(text(el, "wt-lozenge")).toBe("Paused");
    expect(text(el, "[data-test=stream-last] [slot=below]")).toBe(
      "Live backups have been paused to prevent this box's disk from filling up. Ensure that both this box and the backup location are online. Live backups will restart automatically.",
    );
    expect(q(el, "[data-test=stream-lag]")).not.toBeNull();
  });

  it.each([["off", "stopped", "stream.state.not_running"]] as const)(
    "words a supervisor that is %s for %s as %s",
    async (state, reason, key) => {
      const { el } = await mount(stubApi({}, withStatus({ ...STREAMING, state, reason })));
      expect(text(el, "[data-test=stream-state]")).toBe(t(key));
      expect(q(el, "[data-test=stream-lag]")).not.toBeNull();
    },
  );

  it.each([false, true])("hides advice while editing (elsewhere %s)", async (away) => {
    const cloud = place("cloud", away ? { ...CLOUD_ENDED, cloudElsewhere: true } : CLOUD_ENDED);
    const advice = t(away ? "backup.fault.cloud_elsewhere_action.reason" : "cloud.connect_again");
    const { el } = await mount(
      stubApi({}, { ...ON, bucket: null, status: { ...STREAMING, toCloud: true } }),
      { scheduled: scheduled([cloud]) },
    );
    expect(text(el, "[data-test=stream-state]")).toContain(advice);
    await press(el, "change");
    expect(text(el, "[data-test=stream-state]")).toContain(
      t(away ? "backup.fault.cloud_elsewhere.reason" : "backup.fault.cloud_disconnected.reason"),
    );
    expect(text(el, "[data-test=stream-state]")).not.toContain(advice);
  });

  it("links a refused Cloud upload to Cloud services and leaves out access key advice", async () => {
    const bucketProblem = { reason: "access_denied", since: STREAMING.stateSince };
    const { el } = await mount(
      stubApi({}, { ...ON, bucket: null, status: { ...STREAMING, bucketProblem, toCloud: true } }),
    );
    const link = q(el, 'wt-button[href="/cloud"]');
    expect(link?.textContent?.trim()).toBe("Go to Cloud services");
    expect(text(el, "[data-test=stream-state]")).toBe(
      "Waitron Cloud is refusing this box. New changes may not be saved to Waitron Cloud, but you can keep selling. This box will keep trying automatically.",
    );
    expect(q(el, "[data-test=bucket-problem]")).toBeNull();
    const go = vi.fn();
    el.addEventListener("wt-alert-go-to", go);
    link!.click();
    expect(go.mock.calls[0]?.[0].detail).toEqual({ screen: "cloud" });
  });

  it.each([
    [
      "pointer_changed",
      "Another box may have saved a file to the same backup location. Live backups on this box have been paused to avoid overwriting the other box's files. If this box still serves your venue, configure a new backup location with Change location in Live backup to restart live backups.",
    ],
    [
      "pointer_newer_term",
      "Another box may have taken over this venue's live backup. Live backups on this box have been paused, and restarting this box won't restart them. If this box still serves your venue, configure a new, unused backup location or folder with Change location in Live backup.",
    ],
  ])("gives the matching guidance after %s", async (reason, hint) => {
    const { el } = await mount(stubApi({}, withStatus({ ...STREAMING, state: "refused", reason })));
    expect(text(el, "wt-lozenge")).toBe("Failed");
    expect(text(el, "[data-test=stream-state]")).toContain(hint);
    if (reason === "pointer_changed") expect(text(el, "[data-test=stream-state]")).toBe(hint);
    await press(el, "change");
    expect(text(el, "[data-test=stream-state]")).toBe(hint.split(" If this box")[0]);
    expect(q(el, "[data-test=stream-lag]")).not.toBeNull();
  });

  it.each([
    [
      "en-GB",
      "The folder in your backup location contains another venue's backup, or a backup that this version of Waitron can't use. That backup hasn't been changed. Configure an unused folder with Change location in Live backup to start live backups.",
    ],
    [
      "es-ES",
      "La carpeta de la ubicación de la copia de seguridad contiene la copia de otro local, o una copia que esta versión de Waitron no puede usar. Esa copia no se ha modificado. Configura una carpeta sin usar con «Cambiar la ubicación» en Copia en directo para iniciar las copias en directo.",
    ],
  ])("explains an occupied bucket folder in %s", async (locale, message) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mount(
        stubApi({}, withStatus({ ...STREAMING, state: "refused", reason: "folder_in_use" })),
      );
      expect(text(el, "[data-test=stream-state]")).toBe(message);
      expect(q(el, "[data-test=restart]")).toBeNull();
    } finally {
      setLocale(previous);
    }
  });

  it.each([
    [
      "set up but not started",
      { state: "off", reason: "no_membership", stateSince: STREAMING.stateSince },
    ],
    ["plainly off", { state: "off" }],
  ] as const)(
    "says a copy that is %s is not running, with no lag or last-copy rows",
    async (_n, status) => {
      const { el } = await mount(stubApi({}, withStatus(status)));
      expect(text(el, "[data-test=stream-state]")).toBe(
        "reason" in status
          ? "New changes aren't being saved to your backup location. This box has no record linking this box to this venue."
          : t("stream.state.not_running"),
      );
      expect(q(el, "[data-test=stream-lag]")).toBeNull();
      expect(q(el, "[data-test=stream-last]")).toBeNull();
      expect(q(el, "[data-test=bucket-problem]")).toBeNull();
    },
  );

  it("names the bucket check that is failing, in words", async () => {
    const bucketProblem = { reason: "access_denied", since: STREAMING.stateSince };
    const { el } = await mount(stubApi({}, withStatus({ ...STREAMING, bucketProblem })));
    expect(text(el, "[data-test=bucket-problem] wt-lozenge")).toBe(t("backup.front.failed"));
    expect(text(el, "[data-test=bucket-problem]")).toBe(t("stream.probe.access_denied"));
  });

  it("falls back to the bucket alert's sentence for a failing check it has no words for, never the reason's text", async () => {
    const bucketProblem = { reason: "<i>made_up</i>", since: STREAMING.stateSince };
    const { el } = await mount(stubApi({}, withStatus({ ...STREAMING, bucketProblem })));
    expect(text(el, "[data-test=bucket-problem]")).toBe(
      alertMessage("backup.stream_bucket_unusable", {}),
    );
    await press(el, "change");
    expect(text(el, "[data-test=bucket-problem]")).toMatch(/will keep trying automatically\.$/);
  });

  it("shows a failed read's alert beside an earlier refusal's, and the refusal stays once reads succeed again", async () => {
    const api = stubApi({
      testStreamBucket: vi.fn().mockRejectedValue({ code: "backup.stream_test_failed" }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "test");
    await refresh(el, api, { code: "connection.failed" });
    expect(await bottomOf(el)).toBe(codeMessage("backup.stream_test_failed"));
    expect(text(el, "[data-test=read-failure] [role=alert]")).toBe(
      readStateCopy(currentLocale()).unreachable,
    );
    await refresh(el, api, OFF);
    expect(q(el, "[data-test=read-failure]")).toBeNull();
    expect(await bottomOf(el)).toBe(codeMessage("backup.stream_test_failed"));
  });

  it("tells the Backups screen to read its status again once Save has stored the bucket", async () => {
    const api = stubApi();
    const invalidate = vi.spyOn(api.liveData, "invalidate");
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    expect(invalidate).toHaveBeenCalledWith([{ type: "backup_status" }]);
  });

  it("tells the Backups screen to read the bucket copy again once Turn off has stopped it", async () => {
    const api = stubApi({}, ON);
    const invalidate = vi.spyOn(api.liveData, "invalidate");
    const { el } = await mount(api);
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(api.turnOffStream).toHaveBeenCalledOnce();
    expect(invalidate).toHaveBeenCalledWith([{ type: "backup_status" }]);
  });

  it("does not tell the Backups screen anything when Turn off is refused", async () => {
    const api = stubApi(
      { turnOffStream: vi.fn().mockRejectedValue({ code: "backup.reload_in_progress" }) },
      ON,
    );
    const invalidate = vi.spyOn(api.liveData, "invalidate");
    const { el } = await mount(api);
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(api.turnOffStream).toHaveBeenCalledOnce();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("does not tell the Backups screen anything when Save is refused", async () => {
    const api = stubApi({
      saveStreamSettings: vi.fn().mockRejectedValue({ code: "backup.reload_in_progress" }),
    });
    const invalidate = vi.spyOn(api.liveData, "invalidate");
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("drops a failed automatic read's alert once a later read succeeds", async () => {
    const api = stubApi({}, ON);
    const { el } = await mount(api);
    await refresh(el, api, { code: "connection.failed" });
    expect(text(el, "[role=alert]")).toBe(readStateCopy(currentLocale()).unreachable);
    await refresh(el, api, ON);
    expect(q(el, "[role=alert]")).toBeNull();
  });

  it("keeps a refused Test's alert when an automatic read succeeds afterwards", async () => {
    const api = stubApi({
      testStreamBucket: vi.fn().mockRejectedValue({ code: "backup.stream_test_failed" }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "test");
    await refresh(el, api, OFF);
    expect(await bottomOf(el)).toBe(codeMessage("backup.stream_test_failed"));
  });

  it("keeps a refused Test's alert if a later read takes the form away", async () => {
    const api = stubApi({
      testStreamBucket: vi.fn().mockRejectedValue({ code: "backup.stream_test_failed" }),
    });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "test");
    expect(await bottomOf(el)).toBe(codeMessage("backup.stream_test_failed"));

    await refresh(el, api, { ...OFF, isPrimary: false });
    expect(q(el, "[data-test=test]")).toBeNull();
    expect(text(el, "[role=alert]")).toBe(codeMessage("backup.stream_test_failed"));
  });

  it("explains, in this panel's words, a save refused because the box's recovery key is too short", async () => {
    const refusal = { code: "backup.recovery_key_too_short", params: { min: 12 } };
    const api = stubApi({ saveStreamSettings: vi.fn().mockRejectedValue(refusal) });
    const { el } = await mount(api);
    fillRequired(el);
    await press(el, "save");
    expect(await bottomOf(el)).toBe(t("stream.error.recovery_key_too_short"));
  });

  it.each(["en-GB", "es-ES"])(
    "in %s, explains why the live backup cannot use the backup key, with no button inside the alert",
    async (locale) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({
          saveStreamSettings: vi
            .fn()
            .mockRejectedValue({ code: "backup.recovery_key_too_short", params: { min: 12 } }),
        });
        const { el } = await mount(api);
        fillRequired(el);
        await press(el, "save");
        const alert = await bottomOf(el);
        expect(alert).toBe(
          locale === "en-GB"
            ? "The backup key this box holds is too short, so the live backup cannot use it."
            : "La clave de las copias de este servidor es demasiado corta, así que la copia en directo no puede usarla.",
        );
        expect(q(el, "[data-test=recovery-key-action]")).toBeNull();
      } finally {
        setLocale(before);
      }
    },
  );

  it("Cancel leaves the bucket as it was", async () => {
    const api = stubApi({}, ON);
    const { el } = await mount(api);
    await press(el, "change");
    type(el, "bucket-name", "other-bucket");
    await press(el, "cancel");
    expect(q(el, "wt-input")).toBeNull();
    expect(api.saveStreamSettings).not.toHaveBeenCalled();
  });

  it("offers nothing to change on a box that is not the primary", async () => {
    const { el } = await mount(stubApi({}, { ...OFF, isPrimary: false }));
    expect(q(el, ".box [data-test=not-primary]")).not.toBeNull();
    expect(text(el, "[data-test=not-primary]")).toBe(t("stream.not_primary"));
    expect(el.shadowRoot!.querySelector("wt-input")).toBeNull();
  });

  it("Turn off stops the copy", async () => {
    const api = stubApi({}, ON);
    const { el } = await mount(api);
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(api.turnOffStream).toHaveBeenCalled();
    expect(focusedName(el)).toBe("bucket-endpoint");
    expect(field(el, "bucket-region")).not.toBeNull();
  });

  it("keeps the copy on and says why when Turn off is refused", async () => {
    const api = stubApi(
      { turnOffStream: vi.fn().mockRejectedValue({ code: "backup.reload_in_progress" }) },
      ON,
    );
    const { el } = await mount(api);
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(text(el, "[data-error][role=alert]")).toBe(codeMessage("backup.reload_in_progress"));
    expect(text(el, "[data-test=stream-state]")).toBe(t("stream.state.streaming"));
    const alert = q(el, "[data-error][role=alert]")!;
    expect(alert.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      q(el, "[data-test=turn-off]")!.getBoundingClientRect().top,
    );
  });

  it.each([
    ["en", "Turn off this copy?"],
    ["es-ES", "¿Desactivar esta copia?"],
  ])("turns off only on a second, confirming tap (%s)", async (locale, wording) => {
    const before = currentLocale();
    setLocale(locale);
    try {
      const api = stubApi({}, ON);
      const { el } = await mount(api);
      await press(el, "turn-off");
      expect(api.turnOffStream).not.toHaveBeenCalled();
      expect(text(el, "[data-test=turn-off]")).toBe(wording);
      expect(q(el, "[data-test=turn-off]")?.getAttribute("variant")).toBe("danger");
      await press(el, "turn-off");
      expect(api.turnOffStream).toHaveBeenCalledOnce();
    } finally {
      setLocale(before);
    }
  });

  it("forgets a first Turn off tap when the owner goes to change the bucket instead", async () => {
    const api = stubApi({}, ON);
    const { el } = await mount(api);
    await press(el, "turn-off");
    await press(el, "change");
    await press(el, "cancel");
    expect(text(el, "[data-test=turn-off]")).toBe(t("stream.turn_off"));
    await press(el, "turn-off");
    expect(api.turnOffStream).not.toHaveBeenCalled();
  });

  it("forgets a first Turn off tap once a read finds the copy turned off elsewhere", async () => {
    const api = stubApi({}, ON);
    const { el } = await mount(api);
    await press(el, "turn-off");
    await refresh(el, api, OFF);
    await refresh(el, api, ON);
    expect(text(el, "[data-test=turn-off]")).toBe(t("stream.turn_off"));
    await press(el, "turn-off");
    expect(api.turnOffStream).not.toHaveBeenCalled();
  });

  it("keeps a first Turn off tap across a read that finds the copy still on", async () => {
    const api = stubApi({}, ON);
    const { el } = await mount(api);
    await press(el, "turn-off");
    await refresh(el, api, ON);
    await press(el, "turn-off");
    expect(api.turnOffStream).toHaveBeenCalledOnce();
  });

  it("takes away a refused Turn off's alert when the owner taps Turn off again", async () => {
    const api = stubApi(
      { turnOffStream: vi.fn().mockRejectedValue({ code: "backup.reload_in_progress" }) },
      ON,
    );
    const { el } = await mount(api);
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(q(el, "[role=alert]")).not.toBeNull();
    await press(el, "turn-off");
    expect(q(el, "[role=alert]")).toBeNull();
    expect(text(el, "[data-test=turn-off]")).toBe(t("stream.turn_off_confirm"));
  });

  it("holds Turn off while its request is running, so a further tap sends nothing", async () => {
    let finish!: (value: StreamSettingsView) => void;
    const api = stubApi(
      { turnOffStream: vi.fn(() => new Promise<StreamSettingsView>((r) => (finish = r))) },
      ON,
    );
    const { el } = await mount(api);
    await press(el, "turn-off");
    await press(el, "turn-off");
    const button = q(el, "[data-test=turn-off]") as HTMLElement & { disabled: boolean };
    expect(button.disabled).toBe(true);
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(api.turnOffStream).toHaveBeenCalledOnce();
    vi.mocked(api.getStreamSettings).mockResolvedValue(OFF);
    finish(OFF);
    await flush(el);
    expect(field(el, "bucket-region")).not.toBeNull();
  });

  it("keeps a new Turn off held when an earlier one sent before the panel was re-added answers", async () => {
    const answers: ((value: StreamSettingsView) => void)[] = [];
    const api = stubApi(
      {
        turnOffStream: vi.fn(
          () => new Promise<StreamSettingsView>((resolve) => answers.push(resolve)),
        ),
      },
      ON,
    );
    const { el, host } = await mount(api);
    await press(el, "turn-off");
    await press(el, "turn-off");
    el.remove();
    host.append(el);
    await flush(el);
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(api.turnOffStream).toHaveBeenCalledTimes(2);
    answers[0]!(OFF);
    await flush(el);
    const button = q(el, "[data-test=turn-off]") as HTMLElement & { disabled: boolean };
    expect(button.disabled).toBe(true);
  });

  it("says why when the settings cannot be read", async () => {
    const api = stubApi({
      getStreamSettings: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mount(api);
    expect(text(el, "[data-error][role=alert]")).toBe(codeMessage("authorization.not_permitted"));
    expect(q(el, "wt-input")).toBeNull();
  });

  it("offers Try again when the first read of the settings fails, and reads them again", async () => {
    const getStreamSettings = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(OFF);
    const { el } = await mount(stubApi({ getStreamSettings }));
    expect(text(el, "[data-first-read-failed] [role=alert]")).toBe(t("stream.settings_load_error"));
    expect(q(el, "[data-test=read-failure]")).toBeNull();
    q(el, "[data-first-read-retry]")!.click();
    await expect.poll(() => q(el, "wt-input")).not.toBeNull();
    expect(getStreamSettings).toHaveBeenCalledTimes(2);
    expect(q(el, "[data-first-read-failed]")).toBeNull();
  });

  it("fits a phone's width with the copy on", async () => {
    await page.viewport(390, 844);
    try {
      const { el, host } = await mount(stubApi({}, ON));
      // State the width measured, not the one asked for (testing-guide.md, "A width you set…").
      expect(window.innerWidth).toBe(390);
      expect(el.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

describe("A1089 unsafe bucket settings choices", () => {
  for (const locale of ["en-GB", "es-ES"] as const) {
    it(`shows a settings refusal and lets you test and save corrected settings (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const refused = withStatus({ ...STREAMING, state: "refused", reason: "config_unsafe" });
        const api = stubApi({}, refused);
        vi.mocked(api.testStreamBucket).mockRejectedValueOnce({
          code: "backup.stream_config_unsafe",
          params: { field: "prefix" },
        });
        const { el } = await mount(api);
        const message = t("backup.fault.stream_settings.reason");
        expect(text(el, "[data-test=stream-state]")).toBe(message);
        expect(message).toContain(text(el, "[data-test=change]"));
        await press(el, "change");
        expect(text(el, "[data-test=stream-state]")).toBe(
          locale === "en-GB"
            ? "This box couldn't use the saved live backup settings, so new changes aren't being saved there. You can keep selling."
            : message.split(". ").slice(0, 2).join(". ") + ".",
        );
        for (const action of ["test", "save", "cancel"]) {
          expect(q(el, `[data-test=${action}]`)).not.toBeNull();
          expect(message).not.toContain(text(el, `[data-test=${action}]`));
        }
        type(el, "bucket-secret-access-key", "replacement-test-secret");
        type(el, "bucket-prefix", "saved/../copy");
        await press(el, "test");
        expect(field(el, "bucket-prefix").error).toBe(t("stream.field.prefix_folders"));
        expect(field(el, "bucket-prefix").value).toBe("saved/../copy");
        expect(api.saveStreamSettings).not.toHaveBeenCalled();
        type(el, "bucket-prefix", "saved/copy");
        await press(el, "test");
        expect(text(el, "[data-test=test-passed]")).toBe(t("stream.form.test_passed"));
        expect(api.saveStreamSettings).not.toHaveBeenCalled();
        await press(el, "save");
        expect(api.saveStreamSettings).toHaveBeenCalledExactlyOnceWith({
          endpoint: "",
          region: "eu-west-1",
          bucket: "venue-copy",
          prefix: "saved/copy",
          accessKeyId: "AKIAEXAMPLE",
          secretAccessKey: "replacement-test-secret",
        });
        expect(text(el, "[data-test=stream-state]")).toBe(t("stream.state.streaming"));
        expect(q(el, "[data-test=change]")).not.toBeNull();
        expect(api.turnOffStream).not.toHaveBeenCalled();
      } finally {
        setLocale(previous);
      }
    });

    it(`lets you cancel a settings change without a save or shutdown (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const refused = withStatus({ ...STREAMING, state: "refused", reason: "config_unsafe" });
        const api = stubApi({}, refused);
        const { el } = await mount(api);
        const message = t("backup.fault.stream_settings.reason");
        expect(message).not.toContain(t("stream.form.cancel"));
        await press(el, "change");
        type(el, "bucket-prefix", "reconsidered");
        await press(el, "cancel");
        expect(q(el, "[data-test=change]")).not.toBeNull();
        expect(text(el, "[data-test=stream-state]")).toBe(message);
        expect(api.saveStreamSettings).not.toHaveBeenCalled();
        expect(api.testStreamBucket).not.toHaveBeenCalled();
        expect(api.turnOffStream).not.toHaveBeenCalled();
      } finally {
        setLocale(previous);
      }
    });
  }
});

describe("stream-settings-panel: Start the copy again", () => {
  const STOPPED = withStatus({ ...STREAMING, state: "off", reason: "supervisor_failed" });

  it.each([
    ["en-GB", "Start the copy again"],
    ["es-ES", "Volver a iniciar la copia"],
  ])("is offered in %s when the copy stopped by itself", async (locale, label) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mount(stubApi({}, STOPPED));
      expect(text(el, "[data-test=restart]")).toBe(label);
    } finally {
      setLocale(previous);
    }
  });

  it.each([
    [
      "en-GB",
      "New changes aren't being saved to your backup location. The file that marks the current copy couldn't be found or saved. Restart live backups with Start the copy again, in Backups.",
      "Start the copy again",
    ],
    [
      "es-ES",
      "Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad. No se ha podido encontrar ni guardar el archivo que marca la copia actual. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
      "Volver a iniciar la copia",
    ],
  ])("explains the missing pointer and offers recovery in %s", async (locale, message, label) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const restartStream = vi.fn().mockResolvedValue(ON);
      const api = stubApi(
        { restartStream },
        withStatus({ ...STREAMING, state: "refused", reason: "pointer_missing" }),
      );
      const { el } = await mount(api);
      expect(text(el, "[data-test=stream-state]")).toBe(message);
      expect(text(el, "[data-test=restart]")).toBe(label);
      expect(disabled(el, "restart")).toBe(false);
      await press(el, "restart");
      expect(restartStream).toHaveBeenCalledOnce();
    } finally {
      setLocale(previous);
    }
  });

  it("is offered when the box could not start the copy", async () => {
    const { el } = await mount(
      stubApi({}, withStatus({ state: "off", reason: "start_failed", stateSince: "x" })),
    );
    expect(text(el, "[data-test=stream-state]")).toContain(t("stream.restart"));
    await press(el, "change");
    expect(q(el, "[data-test=restart]")).toBeNull();
    expect(text(el, "[data-test=stream-state]")).toBe(
      "New changes aren't being saved to your backup location. The live backup failed to start.",
    );
  });

  it.each<[string, StreamStatusView]>([
    ["streaming", STREAMING],
    [
      "the venue does not recognise this box",
      { state: "off", reason: "no_membership", stateSince: "x" },
    ],
    [
      "the copy refused for an unknown reason",
      { ...STREAMING, state: "refused", reason: "unexplained" },
    ],
    ["the copy marker changed", { ...STREAMING, state: "refused", reason: "pointer_changed" }],
    [
      "the first start after a restore waits",
      { state: "off", reason: "first_start_pending", stateSince: "x" },
    ],
    ["off with no reason", { state: "off" }],
    [
      "the copy has not started yet",
      { ...STREAMING, state: "off", reason: null, generation: null },
    ],
    ["the copy was stopped", { ...STREAMING, state: "off", reason: "stopped" }],
    ["the settings are unsafe", { ...STREAMING, state: "refused", reason: "config_unsafe" }],
    [
      "a newer box writes the copy",
      { ...STREAMING, state: "refused", reason: "pointer_newer_term" },
    ],
  ])("is not offered when %s", async (_, status) => {
    const { el } = await mount(stubApi({}, withStatus(status)));
    expect(q(el, "[data-test=stream-status]")).not.toBeNull();
    expect(q(el, "[data-test=restart]")).toBeNull();
  });

  it.each<[string, StreamStatusView]>([
    ["the copy failed", { ...STREAMING, state: "off", reason: "supervisor_failed" }],
    [
      "the copying program is missing",
      { ...STREAMING, state: "off", reason: "litestream_unavailable" },
    ],
    [
      "the recovery data could not be prepared",
      { state: "off", reason: "reseal_required", stateSince: "x" },
    ],
  ])("is offered when %s", async (_, status) => {
    const { el } = await mount(stubApi({}, withStatus(status)));
    expect(q(el, "[data-test=restart]")).not.toBeNull();
  });

  it("says the copy needs a new backup key", async () => {
    const { el } = await mount(
      stubApi(
        {},
        withStatus({
          state: "off",
          reason: "numbered_key_required",
          stateSince: STREAMING.stateSince,
        }),
      ),
    );
    expect(text(el, "[data-test=stream-state]")).toBe(
      "Live backups have stopped because this box's backup key is an old type. You can keep selling. Change the backup key in Keys and backup check to restart live backups. If you don't have a master key yet, make one first.",
    );
    expect(q(el, "[data-test=restart]")).toBeNull();
  });

  it("opens Diagnostics and stacks the retry and settings buttons on a phone", async () => {
    await page.viewport(390, 844);
    try {
      const { el } = await mount(stubApi({}, STOPPED));
      const goTo = vi.fn();
      el.addEventListener("wt-alert-go-to", goTo);
      await press(el, "go-to-diagnostics");
      expect(goTo.mock.calls[0]![0].detail).toEqual({ screen: "diagnostics" });

      const actions = ["restart", "change", "turn-off"].map((name) =>
        q(el, `[data-test=${name}]`)!,
      );
      const [retry, change, off] = actions.map((button) => button.getBoundingClientRect());
      expect(change!.top).toBeGreaterThan(retry!.bottom);
      const label = document.createRange();
      label.selectNodeContents(actions[2]!);
      const left = q(el, "[data-test=location]")!.getBoundingClientRect().left;
      expect(Math.abs(label.getBoundingClientRect().left - left)).toBeLessThan(3);
      expect(off!.top).toBeGreaterThan(change!.bottom);
      expect(actions[2]!.getAttribute("variant")).toBe("ghost");
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("is not offered while the Change location form is open", async () => {
    const { el } = await mount(stubApi({}, STOPPED));
    expect(q(el, "[data-test=restart]")).not.toBeNull();
    await press(el, "change");
    expect(field(el, "bucket-region")).not.toBeNull();
    expect(q(el, "[data-test=restart]")).toBeNull();
  });

  it("holds the button while its request is running, so a further tap sends nothing", async () => {
    let finish!: (value: StreamSettingsView) => void;
    const api = stubApi(
      { restartStream: vi.fn(() => new Promise<StreamSettingsView>((r) => (finish = r))) },
      STOPPED,
    );
    const { el } = await mount(api);
    await press(el, "restart");
    const button = q(el, "[data-test=restart]") as HTMLElement & { disabled: boolean };
    expect(button.disabled).toBe(true);
    await press(el, "restart");
    await press(el, "restart");
    expect(api.restartStream).toHaveBeenCalledOnce();
    vi.mocked(api.getStreamSettings).mockResolvedValue(ON);
    finish(ON);
    await flush(el);
    expect(text(el, "[data-test=stream-state]")).toBe(t("stream.state.streaming"));
  });

  it("starts the copy, shows the new state and tells the Backups screen", async () => {
    const restartStream = vi.fn(() => {
      vi.mocked(api.getStreamSettings).mockResolvedValue(ON);
      return Promise.resolve(ON);
    });
    const api = stubApi({ restartStream }, STOPPED);
    const invalidate = vi.spyOn(api.liveData, "invalidate");
    const { el } = await mount(api);
    await press(el, "restart");
    expect(restartStream).toHaveBeenCalledOnce();
    expect(text(el, "[data-test=stream-state]")).toBe(t("stream.state.streaming"));
    expect(q(el, "[data-test=restart]")).toBeNull();
    expect(invalidate).toHaveBeenCalledWith([{ type: "backup_status" }]);
  });

  it("shows why the box refused to start the copy", async () => {
    const restartStream = vi
      .fn()
      .mockRejectedValue({ code: "backup.stream_held_by_another_box", params: {} });
    const api = stubApi({ restartStream }, STOPPED);
    const invalidate = vi.spyOn(api.liveData, "invalidate");
    const { el } = await mount(api);
    await press(el, "restart");
    expect(text(el, "[data-error][role=alert]")).toBe(
      "Another box may be writing the copy, so this box refused to try again.",
    );
    expect(invalidate).not.toHaveBeenCalled();
    const alert = q(el, "[data-error][role=alert]")!;
    expect(el.shadowRoot!.querySelectorAll("[data-error][role=alert]")).toHaveLength(1);
    const statusBottom = q(el, "[data-test=stream-status]")!.getBoundingClientRect().bottom;
    expect(alert.getBoundingClientRect().top - statusBottom).toBeCloseTo(16, 0);
    const buttonTop = q(el, "[data-test=restart]")!.getBoundingClientRect().top;
    expect(buttonTop - alert.getBoundingClientRect().bottom).toBeCloseTo(12, 0);
  });
});

it.each([
  ["set up", ON, true],
  ["not set up", OFF, false],
])("asked to open its form, opens it once on a copy that is %s", async (_, settings, cancels) => {
  const { el } = await mount(stubApi({}, settings), { openRequested: true });
  await expect.poll(() => q(el, "wt-input[name=bucket-name]")).not.toBeNull();
  expect(q(el, "[data-test=cancel]") !== null).toBe(cancels);
  if (!cancels) return;
  q(el, "[data-test=cancel]")!.click();
  await flush(el);
  el.api.liveData.invalidate([{ type: "backup_status" }]);
  await flush(el);
  expect(q(el, "wt-input[name=bucket-name]")).toBeNull();
});

it("shows the shared first read while settings are pending", async () => {
  const { el } = await mount(stubApi({ getStreamSettings: () => new Promise(() => {}) }));
  expect(q(el, "[data-test=loading]")).not.toBeNull();
});
it("restores focus on a refused save and a successful save", async () => {
  const api = stubApi();
  vi.mocked(api.saveStreamSettings).mockRejectedValueOnce({ code: "backup.reload_in_progress" });
  const { el } = await mount(api);
  fillRequired(el);
  await press(el, "save");
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=save]"));
  await press(el, "save");
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=change]"));
});
it("shows a spinner and restores focus after restarting", async () => {
  let finish!: (value: StreamSettingsView) => void;
  const api = stubApi(
    {
      restartStream: vi
        .fn()
        .mockRejectedValueOnce({ code: "backup.reload_in_progress" })
        .mockImplementation(
          () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        ),
    },
    withStatus({ ...STREAMING, state: "off", reason: "start_failed" }),
  );
  const { el } = await mount(api);
  await press(el, "restart");
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=restart]"));
  await press(el, "restart");
  expect(el.shadowRoot!.querySelector("wt-button[loading]")).not.toBeNull();
  vi.mocked(api.getStreamSettings).mockResolvedValue(ON);
  finish(ON);
  await flush(el);
  expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=change]"));
});
