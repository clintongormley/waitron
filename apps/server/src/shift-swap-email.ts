import { and, eq, ne, isNotNull } from "drizzle-orm";
import { enqueueMail, MAIL_LIFETIME_MS, readVenue, type Transaction } from "@waitron/db";
import { persons, inspectsInvoicesOnly, readPersonAuthority } from "@waitron/identity";
import type { WaitronModule } from "@waitron/module";
import { requestSwap, offerSwap, selectSwapShifts, shiftSwaps } from "@waitron/workforce";
import { shiftSwapEmail, type ShiftSwapFacts } from "@waitron/ui-core/email";
import { cloudEmailLocale, cloudNoticeLabel } from "./cloud-email.js";
import { mailPreference } from "./manager-email-recipients.js";
import { noticeEmail, readNoticeLogo } from "./text-email.js";
import { ATTENDANCE_RETRY_MS } from "./attendance-email.js";
import type { ClaimedMail, MailKindOwner } from "./mail-sender.js";

async function openSwap(tx: Transaction, id: string, now: Date) {
  const [row] = await selectSwapShifts(tx).where(eq(shiftSwaps.id, id));
  if (
    !row ||
    row.swap.status !== "requested" ||
    row.fromAvailability !== "available" ||
    (row.swap.toShiftId !== null && row.toAvailability !== "available")
  )
    return null;
  const first = Math.min(
    Date.parse(row.fromShift.startsAt),
    row.toShift ? Date.parse(row.toShift.startsAt) : Infinity,
  );
  if (first <= now.getTime()) return null;
  const sender = row.requestId ? row.swap.toPersonId! : row.swap.requestedByPersonId;
  const recipient = row.requestId ? row.swap.requestedByPersonId : row.swap.toPersonId;
  return { row, sender, recipient, first };
}

export async function mayReceiveShiftRequest(tx: Transaction, personId: string) {
  return !inspectsInvoicesOnly(await readPersonAuthority(tx, personId));
}

async function notify(tx: Transaction, id: string) {
  const now = new Date();
  const current = await openSwap(tx, id, now);
  if (!current) return id;
  const { sender, recipient, first } = current;
  const recipients = await tx
    .select({ id: persons.id, email: persons.email })
    .from(persons)
    .where(
      and(
        eq(persons.status, "active"),
        isNotNull(persons.email),
        recipient ? eq(persons.id, recipient) : ne(persons.id, sender),
      ),
    );
  const notAfter = new Date(Math.min(first, now.getTime() + MAIL_LIFETIME_MS.shift_swap));
  for (const person of recipients) {
    if (person.email?.trim() && (await mayReceiveShiftRequest(tx, person.id)))
      await enqueueMail(tx, {
        kind: "shift_swap",
        dedupeKey: "shift_swap:" + id + ":" + person.id,
        subjectId: id,
        personId: person.id,
        now,
        notAfter,
      });
  }
  return id;
}
export async function requestSwapAndNotify(
  tx: Transaction,
  input: Parameters<typeof requestSwap>[1],
) {
  return notify(tx, await requestSwap(tx, input));
}
export async function offerSwapAndNotify(tx: Transaction, input: Parameters<typeof offerSwap>[1]) {
  return notify(tx, await offerSwap(tx, input));
}

export function shiftSwapMail(venueLanguage: string, describe: WaitronModule["describeShifts"]) {
  async function readRetry(tx: Transaction, mail: ClaimedMail, now: Date) {
    if (!mail.subjectId || !mail.personId || Date.parse(mail.notAfter) <= now.getTime())
      return null;
    const current = await openSwap(tx, mail.subjectId, now);
    if (
      !current ||
      current.sender === mail.personId ||
      (current.recipient && current.recipient !== mail.personId)
    )
      return null;
    const { row, sender } = current;
    const [person] = await tx.select().from(persons).where(eq(persons.id, mail.personId));
    if (
      person?.status !== "active" ||
      !person.email?.trim() ||
      !(await mayReceiveShiftRequest(tx, person.id))
    )
      return null;
    const [author] = await tx
      .select({ name: persons.displayName })
      .from(persons)
      .where(and(eq(persons.id, sender), eq(persons.status, "active")));
    if (!author) return null;
    const { fromShiftId, toShiftId } = row.swap;
    const areas = await describe?.(tx, toShiftId ? [fromShiftId, toShiftId] : [fromShiftId]);
    const timing = (id: string, { startsAt, endsAt }: typeof row.fromShift) => ({
      startsAt,
      endsAt,
      area: cloudNoticeLabel(areas?.get(id) ?? "", "") || null,
    });
    const base = { name: cloudNoticeLabel(author.name), shift: timing(fromShiftId, row.fromShift) };
    const facts: ShiftSwapFacts =
      row.requestId && row.toShift && toShiftId
        ? { ...base, kind: "swap", returnShift: timing(toShiftId, row.toShift) }
        : { ...base, kind: row.requestId ? "cover" : row.swap.toPersonId ? "named" : "ask" };
    const { name, timeZone } = await readVenue(tx);
    const { localLanguage } = mailPreference(venueLanguage, person.locale);
    return {
      recipient: person.email.trim(),
      prepared: { name, timeZone, localLanguage, facts, logo: await readNoticeLogo(tx) },
    };
  }
  type Prepared = NonNullable<Awaited<ReturnType<typeof readRetry>>>["prepared"];
  return {
    kind: "shift_swap",
    deliveryRule: "notice",
    retryDelaysMs: Array.from(
      { length: MAIL_LIFETIME_MS.shift_swap / ATTENDANCE_RETRY_MS },
      () => ATTENDANCE_RETRY_MS,
    ),
    longestWaitMs: ATTENDANCE_RETRY_MS,
    claim: readRetry,
    readRetry,
    async compose({ name, timeZone, localLanguage, facts, logo }, mail) {
      const locale = cloudEmailLocale(localLanguage);
      const message = shiftSwapEmail(localLanguage, timeZone, facts);
      return {
        ...(await noticeEmail(name, locale, message, logo)),
        staffNotice: {
          class: "shift_swap",
          displayName: name,
          timeZone,
          locale,
          expiresAt: mail.notAfter,
          facts,
        },
      };
    },
    async settle() {},
  } satisfies MailKindOwner<Prepared> & { readRetry: typeof readRetry };
}
