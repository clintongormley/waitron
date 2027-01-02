import type { ActivityEntry } from "@waitron/db";
import type { BuiltInRoleKey } from "@waitron/identity";
import {
  PERMISSION_LABELS,
  shownRoleName,
  formatAbsoluteDate,
  formatAbsoluteTime,
  formatPercent,
  formatMoney,
  formatMonthInSentence,
  formatDateRange,
  type SupportedLocale,
} from "@waitron/shared";
import type { activityNames } from "./activity-log-names.js";
import { activityWords } from "./i18n/activity-log.js";

export function activityText(
  entry: ActivityEntry,
  locale: SupportedLocale,
  timeZone: string,
  names?: Awaited<ReturnType<typeof activityNames>>,
): { group: string; sentence: string; detail?: string | undefined } | undefined {
  const words = activityWords[locale];
  switch (entry.kind) {
    case "discount.given":
    case "discount.removed":
    case "discount.written_as_it_stood":
    case "bill.overpaid_kept_as_tip":
    case "bill.tip_used":
    case "order.custom_item_added": {
      const number = names?.orders.get(entry.subjectId);
      const order = number === undefined ? "" : words.order + "\u00a0" + number;
      const row = (action: string, approver?: string | null, note?: string) => {
        const name = approver && names?.approvers.get(approver);
        const detail = [note, name && words.approved(name)].filter(Boolean).join(" · ");
        return {
          group: "orders",
          sentence: order ? action + ": " + order : action,
          detail: detail || undefined,
        };
      };
      if (entry.kind === "bill.tip_used" || entry.kind === "bill.overpaid_kept_as_tip")
        return row(words[entry.kind](formatMoney(entry.data.amount, locale)));
      if (entry.kind === "order.custom_item_added")
        return row(
          words.customItem(formatMoney(entry.data.unitPriceGross, locale)),
          entry.data.authorizedBy,
        );
      if (entry.kind === "discount.written_as_it_stood")
        return row(
          words.mismatch,
          entry.data.approvedBy,
          entry.personName ? words.giver + entry.personName : undefined,
        );
      const { action, amount, percentBp, approvedBy } = entry.data;
      if (entry.kind === "discount.removed" && entry.data.left !== null)
        return row(words.lowered(formatMoney(entry.data.left, locale)), approvedBy);
      const value =
        action === "comp"
          ? ""
          : action === "discount_percent"
            ? formatPercent(percentBp! / 100, locale)
            : formatMoney(amount!, locale);
      return row(
        entry.kind === "discount.given" && action === "comp"
          ? words.free(formatMoney(entry.data.takes, locale))
          : words[entry.kind](value, action === "discount_percent"),
        approvedBy,
        entry.kind === "discount.given" ? words.reason + entry.data.reasonName : undefined,
      );
    }
    case "menu.price_changed":
    case "product.price_changed": {
      const { from, to, menuName } = entry.data;
      const product = entry.kind === "product.price_changed" ? entry.data : undefined;
      const action = product?.supplement
        ? words.supplement
        : product?.extraId
          ? words.extra
          : words.price;
      const amount = (value: string | null) =>
        value === null ? words.included : formatMoney(value, locale);
      const name =
        entry.kind === "menu.price_changed"
          ? entry.data.menuName
          : names?.products.get(entry.subjectId)?.name;
      return {
        group: "products",
        sentence: action + " " + (name ?? words.unnamedProduct),
        detail: [
          product?.live && words.liveMenu,
          product && menuName,
          amount(from) + " → " + amount(to),
        ]
          .filter(Boolean)
          .join(" · "),
      };
    }
    case "product.takeaway_vat_corrected":
      return {
        group: "products",
        sentence: words.vat(
          names?.products.get(entry.subjectId)?.name,
          formatPercent(Number(entry.data.rate), locale),
          formatAbsoluteDate(entry.data.from, locale),
        ),
      };
    case "menu_edition.rescheduled":
      return {
        group: "products",
        sentence: words.moved(
          names?.editions.get(entry.subjectId),
          formatAbsoluteTime(entry.data.from, locale, { timeZone }),
          formatAbsoluteTime(entry.data.to, locale, { timeZone }),
        ),
      };
    case "person.email_changed":
      return {
        group: "staff",
        sentence: words.emailChanged(entry.subjectPersonName ?? words.staffMember),
      };
    case "access_role.member_added":
    case "access_role.member_removed": {
      const role = shownRoleName(
        {
          name: entry.data.name,
          builtInKey: entry.data.builtInKey as BuiltInRoleKey | null,
        },
        names?.accessRoles ?? [],
        locale,
      );
      return {
        group: "staff",
        sentence: words[entry.kind](entry.subjectPersonName ?? words.staffMember, role.label),
      };
    }
    case "access_role.permission_added":
    case "access_role.permission_removed": {
      const roles = names?.accessRoles ?? [];
      const role = roles.find((item) => item.id === entry.subjectId);
      const labels: Readonly<Record<string, string>> = PERMISSION_LABELS[locale];
      const permission = labels["permission." + entry.data.permission];
      return {
        group: "staff",
        sentence: words.accessChanged(role ? shownRoleName(role, roles, locale).label : ""),
        detail: permission && words[entry.kind] + permission,
      };
    }
    case "access_role.renamed":
      return { group: "staff", sentence: words.accessRenamed(entry.data.from, entry.data.to) };
    case "access_role.created":
    case "access_role.deleted":
    case "job_role.created":
    case "job_role.hidden":
    case "job_role.deleted":
      return { group: "staff", sentence: words[entry.kind](entry.data.name) };
    case "job_role.renamed":
      return { group: "staff", sentence: words.staffRenamed(entry.data.from, entry.data.to) };
    case "job_role.member_added":
    case "job_role.member_removed":
      return {
        group: "staff",
        sentence: words[entry.kind](entry.subjectPersonName ?? words.staffMember, entry.data.name),
      };
    case "roster.week_copied":
      return {
        group: "staff",
        sentence: words.copied(entry.data.shifts, formatAbsoluteDate(entry.data.week, locale)),
      };
    case "party.allergy_answered": {
      const { answer, guestCount, customer } = entry.data;
      const number = names?.orders.get(entry.subjectId);
      const place =
        number === undefined ? names?.tables.get(entry.subjectId) : words.order + "\u00a0" + number;
      const label = answer === "none" ? words.none : words.allergies(guestCount);
      return {
        group: "service",
        sentence: place ? label + ": " + place : label,
        detail: customer ? words.phone : undefined,
      };
    }
    case "zone.closed_action_confirmed":
      return {
        group: "service",
        sentence: words.afterClose(
          words.zone(names?.zones.get(entry.subjectId)),
          entry.data.closesAt,
        ),
      };
    case "station.closed_for_day":
    case "station.reopened": {
      const station = words.station(names?.stations.get(entry.subjectId));
      const closed = entry.kind === "station.closed_for_day";
      const { sendsTo, authorizedBy } = entry.data;
      const destination = closed && sendsTo && names?.stations.get(sendsTo);
      const approver = authorizedBy !== entry.personId && names?.approvers.get(authorizedBy);
      const detail = [
        destination && words.redirect(destination),
        approver && words.approved(approver),
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        group: "service",
        sentence: closed ? words.closed(station) : words.reopened(station),
        detail: detail || undefined,
      };
    }
    case "dashboard.signed_in":
      return { group: "logins", sentence: words.login, detail: words[entry.data.method] };
    case "dashboard.signed_out":
      return {
        group: "logins",
        sentence:
          entry.personId !== entry.subjectId && entry.subjectPersonName
            ? words.logoutOther(entry.subjectPersonName)
            : words.logout,
      };
    case "backup.master_key_checked":
      return {
        group: "box",
        sentence: words.checked(formatAbsoluteDate(entry.data.archiveAt, locale, timeZone)),
      };
    case "upgrade.allow_requested":
      return { group: "box", sentence: words.allow(entry.data.version) };
    case "upgrade.withdrawn":
      return { group: "box", sentence: words.withdraw(entry.data.version) };
    case "venue.live_started":
      return { group: "box", sentence: words.live };
    case "membership.node_removed":
      return { group: "box", sentence: words.removed };
    case "membership.node_cleared":
      return { group: "box", sentence: words.cleared };
    case "handover.return_abandoned":
      return { group: "box", sentence: words.abandoned };
    case "handover.reset_ordered":
      return { group: "box", sentence: words.reset };
    case "handover.reset_acknowledged":
      return { group: "box", sentence: words.confirmed };
    case "backup.downloaded":
      return { group: "downloads", sentence: words.download };
    case "payroll_export.downloaded":
    case "tax_office.month_requested": {
      const label = entry.kind === "payroll_export.downloaded" ? words.payroll : words.taxOffice;
      return {
        group: "downloads",
        sentence: label + ": " + formatMonthInSentence(entry.data.month, locale),
      };
    }
    case "deferred_payment_export.downloaded":
      return {
        group: "downloads",
        sentence: words.deferred + ": " + formatDateRange(entry.data.from, entry.data.to, locale),
      };
    case "accountant_export.downloaded": {
      const { from, to, invoices, purchases } = entry.data;
      return {
        group: "downloads",
        sentence: words.accountant + ": " + formatDateRange(from, to, locale),
        detail: `${invoices} ${invoices === 1 ? words.invoice : words.invoices}, ${purchases} ${purchases === 1 ? words.purchase : words.purchases}`,
      };
    }
    case "settings.saved": {
      if (!entry.personId) break;
      if (entry.subjectId === "collection_pause")
        return { group: "settings", sentence: words.pause };
      if (entry.subjectId === "online_booking_pause")
        return { group: "settings", sentence: words.bookingPause };
      const settings: Readonly<Record<string, string>> = words.settings;
      if (Object.hasOwn(settings, entry.subjectId))
        return { group: "settings", sentence: words.saved + ": " + settings[entry.subjectId] };
      break;
    }
    case "venue.bank_account_changed":
      return { group: "settings", sentence: words.bank };
    case "taxpayer.domicile_changed":
      return { group: "settings", sentence: words.address };
    case "taxpayer.tax_id_changed":
      return { group: "settings", sentence: words.taxId };
    case "taxpayer.legal_name_changed":
      return { group: "settings", sentence: words.business(entry.data.from, entry.data.to) };
    case "credentials.saved":
    case "credentials.removed": {
      const saved = entry.kind === "credentials.saved";
      if (entry.subjectId === "fiscal.aeat")
        return { group: "settings", sentence: saved ? words.install : words.uninstall };
      if (saved && entry.subjectId === "backup.archive") break;
      const services: Readonly<Record<string, string>> = {
        "payments.sumup": "SumUp",
        "payments.stripe": "Stripe",
        "email.smtp": words.mail,
        "backup.archive": words.storage,
        "backup.stream": words.storage,
      };
      const service = services[entry.subjectId];
      if (typeof service === "string")
        return {
          group: "settings",
          sentence: saved ? words.connect(service) : words.disconnect(service),
        };
    }
  }
  return undefined;
}
