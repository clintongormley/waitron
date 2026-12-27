import type { WaitronDefaults } from "./theme/defaults.js";

interface Link {
  label: string;
  url: string;
}

type Email = {
  sender: string;
  title: string;
  subtitle?: string;
  opening?: { title: string; sentence: string };
  body?: string;
  rows?: readonly (readonly [label: string, value: string])[];
  language: string;
  logo?: { width: number; height: number };
  badge?: string;
  noticeLanguage?: string;
  action?: Link;
  notice?: readonly (string | Link)[];
} & (
  | { highlight: { label: string; value: string }; deadline?: string }
  | { highlight?: never; deadline?: never }
);

function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderEmail({ light, dark }: WaitronDefaults, mail: Email) {
  const { sender, title, highlight, action, notice, badge } = mail;
  const caption = badge ? title + " · " + badge : title;
  const text = [
    [
      sender,
      ...(mail.opening ? [mail.opening.title, mail.opening.sentence, ""] : []),
      caption,
      ...(mail.subtitle ? [mail.subtitle] : []),
      ...(highlight ? [highlight.label, highlight.value] : []),
      ...(mail.deadline ? [mail.deadline] : []),
    ].join("\n"),
    mail.body,
    mail.rows?.map(([label, value]) => label + "  " + value).join("\n"),
    action && action.label + ":\n" + action.url,
    notice?.map((part) => (typeof part === "string" ? part : part.label)).join(""),
  ]
    .filter(Boolean)
    .join("\n\n");

  const link = ({ label, url }: Link, button = false) => {
    if (!/^(https?:\/\/|mailto:)/i.test(url)) return escape(label);
    const style = button
      ? "display:block;padding:12px;border-radius:8px;text-align:center;font-weight:600;text-decoration:none;background:" +
        light["--wt-color-primary"] +
        ";color:" +
        light["--wt-color-on-primary"]
      : "text-decoration:underline;color:" + light["--wt-color-primary-text"];
    return `<a class="${button ? "action" : "contact"}" href="${escape(url)}" style="${style}">${escape(label)}</a>`;
  };
  const border = `border-top:1px solid ${light["--wt-color-border"]}`;
  const rows = mail.rows
    ?.map(
      ([label, value]) =>
        `<tr><th scope="row" class="fact" style="${border};overflow-wrap:normal;text-align:left;font-weight:400;padding:10px 12px 10px 0">${escape(label)}</th><td class="fact" style="${border};text-align:right;font-weight:600;font-variant-numeric:tabular-nums;padding:10px 0">${escape(value)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html lang="${escape(mail.language)}"><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<style>@media (prefers-color-scheme: dark) {
.paper {background:${dark["--wt-color-surface"]} !important;color:${dark["--wt-color-text"]} !important}
.contact {color:${dark["--wt-color-primary-text"]} !important}
.action {background:${dark["--wt-color-primary"]} !important;color:${dark["--wt-color-on-primary"]} !important}
${rows ? `.fact {border-color:${dark["--wt-color-border"]} !important}` : ""}}</style></head>
<body class="paper" style="margin:0;background:${light["--wt-color-surface"]};color:${light["--wt-color-text"]}">
<div style="max-width:560px;margin:auto;padding:24px 16px;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere">
${mail.logo ? `<img src="cid:logo@waitron" alt="" width="${mail.logo.width}" height="${mail.logo.height}" style="display:block;width:auto;height:auto;aspect-ratio:auto;max-width:${mail.logo.width}px;max-height:${mail.logo.height}px;border-radius:4px">` : ""}
<h2 style="margin:8px 0 24px;font:bold 20px/1.3 system-ui,sans-serif">${escape(sender)}</h2>
${mail.opening ? '<h3 style="margin:0;font-size:18px">' + escape(mail.opening.title) + '</h3><p style="margin:8px 0 24px">' + escape(mail.opening.sentence) + "</p>" : ""}<h3 style="margin:0;font-size:18px">${escape(title)}${badge ? '&nbsp; <span style="display:inline-block;font-size:14px;border:1px solid currentColor;padding:3px 6px;border-radius:4px">' + escape(badge) + "</span>" : ""}</h3>${mail.subtitle ? '<p style="margin:8px 0 0">' + escape(mail.subtitle) + "</p>" : ""}
${highlight ? `<p style="margin:8px 0 0">${escape(highlight.label)}<br><strong style="font-size:36px;line-height:1.25;font-variant-numeric:tabular-nums">${escape(highlight.value)}</strong>${mail.deadline ? "<br>" + escape(mail.deadline) : ""}</p>` : ""}
${mail.body ? '<div style="margin-top:22px">' + escape(mail.body).replaceAll("\n", "<br>") + "</div>" : ""}${rows ? '<table width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px">' + rows + "</table>" : ""}${action ? '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:24px"><tr><td class="action" align="center" style="border-radius:8px;mso-padding-alt:12px;background:' + light["--wt-color-primary"] + '">' + link(action, true) + "</td></tr></table>" : ""}
${notice ? `<div lang="${escape(mail.noticeLanguage ?? mail.language)}" style="margin-top:22px">` + notice.map((part) => (typeof part === "string" ? escape(part).replaceAll("\n", "<br>") : link(part))).join("") + "</div>" : ""}
</div></body></html>`;
  return { text, html };
}

export {
  invoicePrivacyNotice,
  INVOICE_EMAIL_NOTICE_WORDS,
  type InvoiceEmailPrivacy,
} from "./email/i18n/invoice-email-notice.js";
export { fillTemplate } from "./email/fill-template.js";
export { mailTime } from "./email/mail-time.js";
export { catalanTemplate, catalanPrefix } from "./email/i18n/catalan-mail.js";
export { mailWords, mailLanguage, type RegionalMailLocale } from "./email/i18n/mail-words.js";
export { attendanceEmail, monthlyHoursEmail } from "./email/hours.js";
export { ATTENDANCE_EMAIL_WORDS } from "./email/i18n/attendance-email.js";
export {
  cancellationOpening,
  invoiceOrderLabel,
  collectionReadyEmail,
} from "./email/i18n/guest-email.js";
