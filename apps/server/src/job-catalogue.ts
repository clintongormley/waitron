export type StepdownMark = { readonly stop: true } | { readonly keepRunning: string };
const stop = { kind: "job", stepdown: { stop: true } } as const;

export const JOB_CATALOGUE = {
  "fiscal.drain": { ...stop, failsHealth: true },
  "peer.watch": stop,
  "payments.reconcile": { ...stop, failsHealth: true },
  "card.follow_up": stop,
  "attendance.end_of_day": stop,
  "mail.send": stop,
  "fiscal.certificate_reminders": stop,
  "booking.missed_requests": stop,
  "booking.room": stop,
  "box.alert_mail": stop,
  "box.name_tag": {
    kind: "job",
    stepdown: { keepRunning: "maintains this disk's advisory venue tag locally" },
  },
  "go_live.cleanup": {
    kind: "job",
    stepdown: {
      keepRunning:
        "deletes the practice restaurant from this box's own disk; stopped, it would leave the box refusing a restore",
    },
  },
  "menu.activation": stop,
  "receipt.owed": stop,
  "fiscal.refused_corrections": stop,
  "bills.close_of_day": stop,
  "collection.release": stop,
  "fiscal.tamper_watch": {
    kind: "job",
    stepdown: {
      keepRunning:
        "checks the append-only triggers and, on a mismatch, records a refusal and restarts the box; local, sends nothing outside the box",
    },
  },
  "clock.watch": stop,
  "storage.free_space": {
    kind: "job",
    stepdown: {
      keepRunning:
        "on low space puts back the spare file and deletes old local backup archives; local, sends nothing outside the box",
    },
  },
  "backups.scheduled": {
    kind: "job",
    stepdown: {
      keepRunning: "keeps running at stepdown; the close stops it with the other runner jobs",
    },
  },
  "backups.download": stop,
  "backups.sealed_state": {
    kind: "job",
    stepdown: {
      keepRunning: "waits for a local refresh, which must be awaited at close, not before",
    },
  },
  "spare.disk_slot": stop,
  stream: {
    kind: "service",
    stepdown: {
      keepRunning:
        "stops after venue.db writers; Cloud snapshots read that database and are awaited afterwards",
    },
  },
  "cloud.connection": stop,
  "cloud.error_reports": stop,
  "cloud.problem_reports": stop,
  housekeeping: stop,
  "cloud.suggestions": stop,
  "cloud.takeover": stop,
  "demo.printer": stop,
  "fiscal.reconciliation": stop,
  "tax_office.month_zip": stop,
  "customer.search": stop,
} as const satisfies Record<
  string,
  { readonly kind: "job" | "service"; readonly stepdown: StepdownMark; readonly failsHealth?: true }
>;
export type JobName = keyof typeof JOB_CATALOGUE;
export const JOB_NAMES: readonly JobName[] = Object.keys(JOB_CATALOGUE) as JobName[];
