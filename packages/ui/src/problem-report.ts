import { html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import type { DirectiveResult } from "lit/directive.js";
import {
  captureClientReport,
  renderClientReport,
  reportDescriptionValid,
  type ClientReportSnapshot,
  type TrailEvent,
} from "@waitron/diagnostics";
import type { LeaveReason } from "@waitron/ui-core/unsaved-changes";
import { draftScopeFor } from "./leave-controller.js";
import { saveFile } from "./save-file.js";
import { currentThemeChoice } from "./theme-choice.js";
import type { ReportDialogCloud, ReportDialogCopy } from "./components/wt-report-dialog.js";
import "./components/wt-report-dialog.js";

interface ReportCapture {
  app: ClientReportSnapshot["app"];
  build: string | null;
  locale: string;
  trail: readonly TrailEvent[];
  navigationScreens?: ReadonlySet<string>;
  makeId?: () => string;
}

interface ProblemReportCopy extends ReportDialogCopy {
  validationError: string;
  downloadFailed: string;
}

export function reportAvailable(): boolean {
  return (
    isSecureContext &&
    (location.protocol === "https:" ||
      ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname))
  );
}

export class ProblemReportController implements ReactiveController {
  private snapshot?: ClientReportSnapshot;
  private description = "";
  private downloadError = "";
  private draft?: ReturnType<typeof draftScopeFor<string>>;
  private opener: HTMLElement | null = null;

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly capture: () => ReportCapture,
  ) {
    host.addController(this);
  }

  private readonly connectionChanged = () => this.host.requestUpdate();

  show(opener: HTMLElement): void {
    if (this.snapshot) return;
    window.addEventListener("online", this.connectionChanged);
    window.addEventListener("offline", this.connectionChanged);
    const { build, locale, ...capture } = this.capture();
    const choice = currentThemeChoice();
    const agent = navigator.userAgent;
    this.snapshot = captureClientReport({
      ...capture,
      client: {
        build,
        locale,
        theme:
          choice === "device"
            ? matchMedia("(prefers-color-scheme: dark)").matches
              ? "dark"
              : "light"
            : choice,
        viewport: { width: innerWidth, height: innerHeight },
        online: navigator.onLine,
        browser: /Firefox\//.test(agent)
          ? "firefox"
          : /(?:Chrome|Chromium|Edg)\//.test(agent)
            ? "chromium"
            : /Safari\//.test(agent)
              ? "safari"
              : "other",
      },
    });
    this.opener = opener;
    this.draft = draftScopeFor(this.host, {
      id: {},
      current: () => this.description,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: () => {
        this.description = "";
        this.downloadError = "";
        this.host.requestUpdate();
      },
    });
    this.draft.scope.commit("");
    this.host.requestUpdate();
  }

  close(): void {
    window.removeEventListener("online", this.connectionChanged);
    window.removeEventListener("offline", this.connectionChanged);
    this.draft?.scope.dispose();
    this.draft = undefined;
    this.snapshot = undefined;
    this.description = "";
    this.downloadError = "";
    this.opener = null;
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.close();
  }

  private readonly beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    const draft = this.draft;
    return (
      !draft?.coordinator ||
      (await draft.coordinator.request({ scopes: [draft.scope.id], reason, proceed() {} })) ===
        "proceeded"
    );
  };

  private download(event: CustomEvent<{ preview: string }>, failure: string): void {
    event.stopPropagation();
    if (!this.snapshot || !reportDescriptionValid(this.description)) return;
    try {
      saveFile(
        new Blob([event.detail.preview], { type: "text/markdown;charset=utf-8" }),
        `problem-report-${this.snapshot.id}.md`,
        document.body,
      );
      this.close();
    } catch {
      this.downloadError = failure;
      this.host.requestUpdate();
    }
  }

  renderDialog(
    { validationError, downloadFailed, ...copy }: ProblemReportCopy,
    cloud?: ReportDialogCloud,
    track: DirectiveResult | typeof nothing = nothing,
  ) {
    const file = this.snapshot ? renderClientReport(this.snapshot, this.description) : undefined;
    return html`<wt-report-dialog
      ${track}
      .open=${this.snapshot !== undefined}
      .description=${this.description}
      .cloud=${copy.local && !navigator.onLine ? undefined : cloud}
      .reportId=${this.snapshot?.id}
      .preview=${file?.text ?? ""}
      .validationError=${file ? "" : validationError}
      .hideDownload=${this.snapshot?.app === "dashboard" && document.documentElement.hasAttribute("data-box-guides")}
      .downloadError=${this.downloadError}
      .opener=${this.opener}
      .beforeClose=${this.beforeClose}
      .copy=${copy}
      @wt-description-change=${(event: CustomEvent<{ value: string; afterFailure?: boolean }>) => {
        event.stopPropagation();
        // The box may already hold the original file under this ID if its reply was lost.
        if (event.detail.afterFailure && this.snapshot)
          this.snapshot = { ...this.snapshot, id: crypto.randomUUID() };
        this.description = event.detail.value;
        this.downloadError = "";
        this.draft?.scope.changed();
        this.host.requestUpdate();
      }}
      @wt-description-saved=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.draft?.scope.commit(event.detail.value);
      }}
      @wt-report-download=${(event: CustomEvent<{ preview: string }>) =>
        this.download(event, downloadFailed)}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.close();
      }}
    ></wt-report-dialog>`;
  }
}

type StaffReportKey =
  | "action.cancel"
  | `problem_report.${
      | "title"
      | "scope"
      | "warning"
      | "description"
      | "preview"
      | "download"
      | "description_invalid"
      | "download_failed"
      | "description_review"
      | "description_direct"
      | "description_waiting"
      | "description_queued"
      | "cloud_preview"
      | "send"
      | "sent"
      | "queued"
      | "refused"
      | "description_refused"}`;

export function staffProblemReportCopy(t: (key: StaffReportKey) => string): ProblemReportCopy {
  return {
    validationError: t("problem_report.description_invalid"),
    downloadFailed: t("problem_report.download_failed"),
    heading: t("problem_report.title"),
    scope: t("problem_report.scope"),
    warning: t("problem_report.warning"),
    description: t("problem_report.description"),
    preview: t("problem_report.preview"),
    cancel: t("action.cancel"),
    download: t("problem_report.download"),
    cloud: {
      descriptionReview: t("problem_report.description_review"),
      descriptionDirect: t("problem_report.description_direct"),
      waiting: t("problem_report.description_waiting"),
      descriptionQueued: t("problem_report.description_queued"),
      preview: t("problem_report.cloud_preview"),
      send: t("problem_report.send"),
      sent: t("problem_report.sent"),
      queued: t("problem_report.queued"),
      refused: t("problem_report.refused"),
      descriptionRefused: t("problem_report.description_refused"),
    },
  };
}
