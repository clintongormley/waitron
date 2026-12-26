import { readContentLanguages } from "@waitron/menu";
import { guestMessage, GUEST_MAIL_SETTINGS } from "@waitron/venue-service";
import type { Logger } from "./logger.js";
import { renderEmail } from "@waitron/ui-core/email";
import { readThemeLogo, mailLogo, type MailLogo } from "./mail-brand.js";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import type { MailKindOwner } from "./mail-sender.js";
import { and, eq, gte, isNotNull, isNull, lt, notExists, sql } from "drizzle-orm";
import {
  collectionSchedule,
  enqueueMail,
  MAIL_LIFETIME_MS,
  outgoingMail,
  readVenue,
  readSettings,
  readVenueClock,
  withTransaction,
  workingOrders,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  businessDayAt,
  businessDayBounds,
  guestMenuWords,
  contentLanguageCode,
  canHandOverCounterOrder,
  waitingOrderReady,
} from "@waitron/shared";
import { readOrderProgress } from "./order-state-counts.js";

const delay = 30_000;

async function collections(tx: Transaction, now: Date, id?: string) {
  const clock = await readVenueClock(tx);
  const { startAt, endAt } = businessDayBounds(clock, businessDayAt(clock, now));
  const rows = await tx
    .select({
      id: workingOrders.id,
      status: workingOrders.status,
      collectedAt: workingOrders.collectedAt,
      orderNumber: workingOrders.orderNumber,
      releasedAt: collectionSchedule.releasedAt,
      wantedAt: collectionSchedule.wantedAt,
      email: collectionSchedule.email,
      language: collectionSchedule.language,
    })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .where(
      and(
        isNull(workingOrders.collectedAt),
        isNull(collectionSchedule.cancelledAt),
        isNotNull(collectionSchedule.releasedAt),
        id === undefined
          ? and(
              eq(workingOrders.status, "settled"),
              gte(collectionSchedule.prepareAt, startAt),
              lt(collectionSchedule.prepareAt, endAt),
              notExists(
                tx
                  .select({ one: sql`1` })
                  .from(outgoingMail)
                  .where(
                    eq(
                      outgoingMail.dedupeKey,
                      sql`'collection_ready:' || ${collectionSchedule.orderId}`,
                    ),
                  ),
              ),
            )
          : eq(collectionSchedule.orderId, id),
      ),
    );
  const progress = await readOrderProgress(
    tx,
    rows.map((row) => row.id),
  );
  return rows.map((row) => {
    const { counts, started } = progress.get(row.id)!;
    const canHandOver = canHandOverCounterOrder(row, counts);
    return {
      ...row,
      ready:
        row.status === "settled" &&
        waitingOrderReady(
          { ...row, counts, canHandOver },
          { started, wantedAt: row.wantedAt, now: now.getTime() },
        ),
    };
  });
}

export async function queueReadyCollections(
  db: Database,
  now: Date,
  stopped: () => boolean | undefined,
) {
  if (!(await collections(db, now)).some((order) => order.ready)) return;
  await withTransaction(db, async (tx) => {
    if (stopped()) return;
    for (const order of await collections(tx, now)) {
      if (!order.ready || stopped()) continue;
      await enqueueMail(tx, {
        kind: "collection_ready",
        subjectId: order.id,
        dedupeKey: "collection_ready:" + order.id,
        now,
        nextAttemptAt: new Date(+now + delay),
        notAfter: new Date(+now + MAIL_LIFETIME_MS.collection_ready),
      });
    }
  });
}

interface ReadyNotice {
  message?: string;
  defaultLanguage?: string;
  logo: MailLogo | null;
  orderNumber: number;
  language: string;
  displayName: string;
  timeZone: string;
}

export function collectionReadyMail(log?: Logger): MailKindOwner<ReadyNotice> {
  return {
    kind: "collection_ready",
    deliveryRule: "invoice",
    retryDelaysMs: [60000, 120000, 240000, 600000],
    longestWaitMs: 600000,
    async claim(tx, mail, now) {
      if (!mail.subjectId) return null;
      const [order] = await collections(tx, now, mail.subjectId);
      if (!order?.email) return null;
      if (!order.ready) return { later: new Date(+now + delay) };
      const { name, timeZone, invoiceLocales } = await readVenue(tx);
      const { doc } = await readSettings(tx, GUEST_MAIL_SETTINGS);
      const { defaultLanguage } = await readContentLanguages(tx, invoiceLocales[0]!);
      let code;
      try {
        code = contentLanguageCode(order.language);
      } catch {
        code = defaultLanguage;
      }
      const message = guestMessage(doc.ready, code, {
        venue: name,
        number: String(order.orderNumber),
      });
      return {
        recipient: order.email,
        prepared: {
          logo: await readThemeLogo(tx).catch(() => {
            log?.("warn", "collection.logo_unavailable");
            return null;
          }),
          orderNumber: order.orderNumber,
          language: order.language,
          defaultLanguage,
          ...(message && { message }),
          displayName: name,
          timeZone,
        },
      };
    },
    async compose(
      { defaultLanguage, message, logo, orderNumber, language, displayName, timeZone },
      mail,
    ) {
      const words = guestMenuWords(language, defaultLanguage ?? "en");
      const subject =
        message ?? words.text.collectionReady!.replace("{number}", String(orderNumber));
      const image = logo && (await mailLogo(logo).catch(() => undefined));
      const { html } = renderEmail(SERVER_THEME_DEFAULTS, {
        sender: displayName,
        language: message ? language : words.language,
        title: message ?? words.text.orderReady!,
        highlight: { label: words.text.yourNumber!, value: String(orderNumber) },
        ...(image && { logo: image.size }),
      });
      return {
        subject,
        html,
        ...(image && { attachments: [image.attachment] }),
        text: subject + "\n" + displayName,
        staffNotice: {
          class: "collection_ready",
          displayName,
          locale: words.language,
          timeZone,
          expiresAt: mail.notAfter,
          facts: { orderNumber },
        },
      };
    },
    async settle() {},
  };
}
