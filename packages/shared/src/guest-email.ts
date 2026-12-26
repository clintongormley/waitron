/** A full stop between words can also be an abbreviation or a missing space. */
export function guestEmailIssue(text: string, ready: boolean) {
  if (text.length > 300) return "long";
  if (ready && /[\n\u2028\u2029]/u.test(text)) return "line";
  if (/\p{Cc}/u.test(text.replaceAll("\n", ""))) return "control";
  if (/https?:|www\.|(?:\d{1,3}\.){3}\d{1,3}/i.test(text)) return "url";
  for (const [, host, suffix] of text.matchAll(/([\p{L}\d-]+)\.([\p{L}]{2,})(?![\p{L}\d-])/gu)) {
    if (/^\d+$/.test(host!) && /^(er|os|as)$/i.test(suffix!)) continue;
    if (/^\p{Lu}\p{Ll}/u.test(suffix!) && !/^(com|org|net|es)$/i.test(suffix!)) continue;
    if (host === "EE" && suffix === "UU") continue;
    return "url";
  }
}
