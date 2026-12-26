import { defineSettingsDocument } from "@waitron/db";
import { contentLanguageCode, resolveReceiptText } from "@waitron/shared";

interface GuestMailSettings {
  ready: Record<string, string>;
  receipt: Record<string, string>;
}

function messages(value: unknown, kind: keyof GuestMailSettings) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const result: Record<string, string> = {};
  for (const [language, text] of Object.entries(value)) {
    if (typeof text !== "string" || text.length > 300) return;
    try {
      contentLanguageCode(language);
    } catch {
      return;
    }
    if (kind === "ready" && /[\r\n\u2028\u2029]/u.test(text)) return;
    if (/\p{Cc}/u.test(text.replaceAll("\n", ""))) return;
    if (/https?:|www\.|[\p{L}\d-]+\.[\p{L}]{2,}/iu.test(text)) return;
    const allowed = new Set(kind === "ready" ? ["venue", "number"] : ["venue", "number", "amount"]);
    for (const token of text.match(/\{[a-z]+\}|[{}]/g) ?? []) {
      if (!allowed.delete(token.slice(1, -1))) return;
    }
    if (text.trim()) result[language] = text.trim();
  }
  return result;
}

export const GUEST_MAIL_SETTINGS = defineSettingsDocument<GuestMailSettings>({
  module: "guest_mail",
  version: 1,
  transfers: false,
  defaults: () => ({ ready: {}, receipt: {} }),
  parse(value) {
    const doc = value as Partial<GuestMailSettings> | null;
    const ready = messages(doc?.ready, "ready");
    if (!ready) return { ok: false, field: "ready" };
    const receipt = messages(doc?.receipt, "receipt");
    if (!receipt) return { ok: false, field: "receipt" };
    return { ok: true, doc: { ready, receipt } };
  },
});

export function guestMessage(
  messages: Record<string, string>,
  language: string,
  details: Record<string, string>,
) {
  return resolveReceiptText(messages, language, language)?.replace(
    /\{(venue|number|amount)\}/g,
    (_, key: string) => details[key]!,
  );
}
