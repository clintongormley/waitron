import type { ContentLanguages } from "@waitron/shared";
import {
  BOX_WORK_LIMIT_MS,
  type DashboardRequest,
  type RequestOptions,
} from "@waitron/dashboard-kit";
import type { ThemeChoices, ThemeWarning } from "@waitron/ui-core/theme";
import { TranslationsApi } from "./translations-api.js";

export interface TestEmailAddress {
  name: string;
  address: string;
}

export interface TestEmailSummary {
  id: string;
  from: TestEmailAddress;
  to: TestEmailAddress[];
  subject: string;
  snippet: string;
  createdAt: string;
  read: boolean;
}

export interface TestEmail extends Omit<TestEmailSummary, "snippet" | "createdAt" | "read"> {
  date: string;
  text: string;
}

export interface EmailInbox {
  mode: "local_capture" | "smtp" | "cloud" | "unconfigured";
  count: number;
  messages: TestEmailSummary[];
}

export interface EmailFailures {
  entries: {
    messageId: string;
    recipient: string | null;
    class:
      | "invoice"
      | "collection_ready"
      | "booking_confirmed"
      | "booking_changed"
      | "booking_requested"
      | "booking_declined"
      | "booking_missed"
      | "booking_cancelled"
      | "booking_reminder"
      | "daily_report"
      | "attendance_question"
      | "shift_swap"
      | "monthly_hours_reminder"
      | "box_alert";
    failedAt: string;
    reason: "hard_bounce" | "complaint" | "provider_suppressed";
    retry?: "available" | "unknown" | "queued";
  }[];
  olderCount: number;
  pause?: { pauseId: string; operatorRequired: boolean };
}

export type EmailRetryResult =
  | {
      status:
        | "queued"
        | "already_queued"
        | "refused"
        | "paused"
        | "blocked"
        | "unknown"
        | "allowance_exhausted";
    }
  | { status: "cooldown"; retryAfterSeconds: number };

export interface EmailSettingsDraft {
  server: string;
  port: number;
  encryption: "starttls" | "tls";
  user: string;
  password: string;
  from: string;
}

export interface GuestEmailDraft {
  ready: Record<string, string>;
  receipt: Record<string, string>;
  revision: number;
}
export interface GuestEmailView extends GuestEmailDraft {
  content: ContentLanguages;
  receiptLocales: string[];
}

export interface DailyReportSettingsDraft {
  enabled: boolean;
  recipientIds: string[];
  revision: number;
}

export interface DailyReportSettingsView extends DailyReportSettingsDraft {
  recipients: { id: string; name: string }[];
}

export interface EmailSettingsView {
  paidCloudEmail?: boolean;
  mode: "smtp" | "local_capture" | "unconfigured";
  editable: boolean;
  settings: (Omit<EmailSettingsDraft, "user" | "password"> & { hasAuthentication: boolean }) | null;
}

export const SMTP_TEST_CODES = [
  "email.test_host_not_found",
  "email.test_connection_refused",
  "email.test_starttls_refused",
  "email.test_tls_refused",
  "email.test_certificate_untrusted",
  "email.test_login_refused",
  "email.test_login_required",
  "email.test_timeout",
  "email.test_refused",
] as const;

export type SmtpTestCode = (typeof SMTP_TEST_CODES)[number];

export type EmailSettingsTestResult = { accepted: true } | { accepted: false; code: SmtpTestCode };

export type ThemeFontFile = { name: string; base64: string };

export interface ThemeView {
  readonly fontName?: string;
  readonly id: string;
  readonly name: string;
  readonly updatedAt: string;
  readonly choices: ThemeChoices | null;
  readonly light: Readonly<Record<string, string>> | null;
  readonly dark: Readonly<Record<string, string>> | null;
  readonly warnings: readonly ThemeWarning[];
}

export interface ThemeList {
  readonly themes: readonly ThemeView[];
  readonly inUse: string | null;
}

export interface ThemeLogoPrint {
  /** The library's display rendition; null when the image is gone. */
  readonly address: string | null;
  readonly papers: Readonly<
    Record<
      "80mm" | "58mm",
      {
        readonly paperDots: number;
        /** Null when the image is gone or will not decode. */
        readonly picture: {
          readonly widthDots: number;
          readonly heightDots: number;
          readonly data: string;
        } | null;
        readonly blackDots: number;
      }
    >
  >;
}

export class EmailThemeApi extends TranslationsApi {
  readonly #request: DashboardRequest;
  constructor(request: DashboardRequest) {
    super(request);
    this.#request = request;
  }
  protected boxWork<T>(
    path: string,
    method: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    return this.#request<T>(path, method, body, { ...options, timeLimitMs: BOX_WORK_LIMIT_MS });
  }
  getEmailInbox(): Promise<EmailInbox> {
    return this.#request<EmailInbox>("/management-api/email", "GET");
  }
  getEmailFailures(): Promise<EmailFailures | null> {
    return this.#request("/management-api/email/failures", "GET");
  }
  resumePaidMail(pauseId: string): Promise<{ status: "resumed" | "changed" }> {
    return this.boxWork("/management-api/email/failures/resume", "POST", { pauseId });
  }
  retryEmailFailure(id: string, recipient: string): Promise<EmailRetryResult> {
    return this.boxWork(`/management-api/email/failures/${encodeURIComponent(id)}/retry`, "POST", {
      recipient,
    });
  }
  getEmailSettings(): Promise<EmailSettingsView> {
    return this.#request<EmailSettingsView>("/management-api/email/settings", "GET");
  }
  getGuestEmailSettings(): Promise<GuestEmailView> {
    return this.#request("/management-api/email/settings/guest", "GET");
  }
  saveGuestEmailSettings(body: GuestEmailDraft): Promise<GuestEmailDraft> {
    return this.#request("/management-api/email/settings/guest", "PUT", body);
  }
  getDailyReportSettings(): Promise<DailyReportSettingsView> {
    return this.#request("/management-api/email/settings/daily-report", "GET");
  }
  saveDailyReportSettings(body: DailyReportSettingsDraft): Promise<DailyReportSettingsDraft> {
    return this.#request("/management-api/email/settings/daily-report", "PUT", body);
  }
  saveEmailSettings(body: EmailSettingsDraft): Promise<{ saved: true }> {
    return this.#request("/management-api/email/settings", "PUT", body);
  }
  removeEmailSettings(): Promise<{ removed: true }> {
    return this.boxWork("/management-api/email/settings", "DELETE");
  }
  testEmailSettings(body: EmailSettingsDraft): Promise<EmailSettingsTestResult> {
    return this.boxWork("/management-api/email/settings/test", "POST", body);
  }
  getTestEmail(id: string): Promise<TestEmail> {
    return this.#request<TestEmail>(
      `/management-api/email/message/${encodeURIComponent(id)}`,
      "GET",
    );
  }
  listThemes(): Promise<ThemeList> {
    return this.#request<ThemeList>("/management-api/themes", "GET");
  }
  saveTheme(id: string, theme: ThemeChoices, fontFile?: ThemeFontFile): Promise<ThemeView> {
    return this.#request<ThemeView>(`/management-api/themes/${id}`, "PUT", { theme, fontFile });
  }
  createTheme(input: {
    name: string;
    theme: ThemeChoices;
    inUse: boolean;
    fontFile?: ThemeFontFile;
  }): Promise<ThemeView> {
    return this.#request<ThemeView>("/management-api/themes", "POST", input);
  }
  renameTheme(id: string, name: string): Promise<ThemeView> {
    return this.#request<ThemeView>(`/management-api/themes/${id}`, "PATCH", { name });
  }
  deleteTheme(id: string): Promise<{ inUse: string | null }> {
    return this.#request<{ inUse: string | null }>(`/management-api/themes/${id}`, "DELETE");
  }
  useTheme(customThemeId: string | null): Promise<{ inUse: string | null }> {
    return this.#request<{ inUse: string | null }>("/management-api/theme-in-use", "PUT", {
      customThemeId,
    });
  }
}
