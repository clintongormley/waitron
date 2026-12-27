import type { Decimal } from "./money.js";

export interface CollectionCancellation {
  number: number;
  amount: Decimal;
}

/** A full stop between words can also be an abbreviation or a missing space. */
export function guestEmailIssue(text: string, ready: boolean) {
  if (text.length > 300) return "long";
  if (ready && /[\n\u2028\u2029]/u.test(text)) return "line";
  if (/\p{Cc}/u.test(text.replaceAll("\n", ""))) return "control";
  if (/https?:|www\.|(?:\d{1,3}\.){3}\d{1,3}/i.test(text)) return "url";
  const words = text.replace(/(?:^|\s)(?:\p{Lu}{2}\.\p{Lu}{2}|\p{L}\.\p{L}{2,4})\.(?=\s|$)/gu, " ");
  for (const [, host, suffix] of words.matchAll(/([\p{L}\d-]+)\.([\p{L}]{2,})(?![\p{L}\d-])/gu)) {
    if (/^\d+$/.test(host!) && /^(er|os|as)$/i.test(suffix!)) continue;
    if (/^\p{Lu}\p{Ll}/u.test(suffix!) && !/^(com|org|net|es|cat|eus|gal|info)$/i.test(suffix!))
      continue;
    return "url";
  }
}
