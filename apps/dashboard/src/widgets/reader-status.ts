import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import type { StatusDotTone } from "./status-dot.js";

export type ReaderStatusKey =
  | "online"
  | "offline"
  | "processing"
  | "unknown"
  | "timed_out"
  | "loading"
  | "unavailable"
  | "unpaired";

export function readerStatusLabel(key: ReaderStatusKey): string {
  switch (key) {
    case "online":
      return t("payments.reader_status_online");
    case "offline":
      return t("payments.reader_status_offline");
    case "processing":
      return t("payments.reader_pairing_processing");
    case "unknown":
      return t("payments.reader_status_unknown");
    case "timed_out":
      return codeMessage("connection.timed_out");
    case "loading":
      return t("payments.reader_status_loading");
    case "unavailable":
      return t("payments.reader_unavailable");
    case "unpaired":
      return t("payments.reader_unpaired");
  }
}

export function readerStatusTone(key: ReaderStatusKey): StatusDotTone {
  switch (key) {
    case "online":
      return "success";
    case "offline":
      return "warning";
    case "loading":
    case "processing":
      return "busy";
    case "unknown":
    case "unpaired":
    case "unavailable":
    case "timed_out":
      return "hollow";
  }
}
