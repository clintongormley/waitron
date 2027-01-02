import type { TillApi } from "../api/client.js";
import type {
  DeviceEquipment,
  DeviceEquipmentRead,
  EquipmentChange,
  EquipmentRole,
  StaffNotice,
} from "../api/device-session-api.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import { EquipmentNfc, type EquipmentCode } from "../state/equipment-nfc.js";
import { EquipmentPoll } from "../state/equipment-poll.js";
import {
  autoPickReader,
  offersRole,
  type EquipmentFlags,
  noEquipmentPicks,
  payReaderOf,
  printerRolesSet,
  readerLoss,
  readerReasonOf,
  stickerName,
  takenFrom,
  withRoleError,
  type FixedReader,
  type ReaderLoss,
} from "../state/pay-equipment.js";
import {
  checkTimeOffered,
  nextNotices,
  pausingNotice,
  waitingStartNotice,
} from "../state/staff-notices.js";
import { pickedUpMessage } from "../widgets/equipment-labels.js";
import type { PayEquipmentPick, PayNotice } from "../widgets/pay-equipment.js";

import type { GuestOrder } from "../api/floor-api.js";

interface TillDeviceEquipmentCallbacks {
  equipmentFlags(): EquipmentFlags;
  takesOrders(): boolean;
  setGuestOrders(orders?: GuestOrder[]): void;
  setWaitingTables(labels?: string[]): void;
  api(): Pick<TillApi, "getGuestOrders" | "getDeviceEquipment" | "setDeviceEquipment">;
  live(): TillLiveConnection | undefined;
  deviceId(): string | undefined;
  deviceMode(): boolean;
  openKitchen(): void;
  operatorSession(): number;
  operatorName(): string;
  loginPending(): boolean;
  isConnected(): boolean;
  paySheetKey(): string | undefined;
  fixedPayReader(): FixedReader | null;
  paymentsStarted(): number;
  staffNotices(): readonly StaffNotice[];
  setStaffNotices(value: readonly StaffNotice[]): void;
  checkTimeOffered(): boolean;
  setCheckTimeOffered(value: boolean): void;
  setPaymentsWait(value: boolean): void;
  setPaymentsPausedOpen(value: boolean): void;
  pinClockNotice(): StaffNotice | undefined;
  setPinClockNotice(value: StaffNotice | undefined): void;
  pinNotices(): StaffNotice[];
  setPinNotices(value: StaffNotice[]): void;
  deviceEquipment(): DeviceEquipment | null;
  setDeviceEquipment(value: DeviceEquipment | null): void;
  equipmentOpen(): boolean;
  setEquipmentOpen(value: boolean): void;
  setEquipmentError(value: { code: string; field?: string } | null): void;
  equipmentTaken(): string | null;
  setEquipmentTaken(value: string | null): void;
  setEquipmentBusy(value: boolean): void;
  setPayEquipmentSaving(value: { role: EquipmentRole; id: string } | null): void;
  payEquipmentErrors(): Partial<Record<EquipmentRole, string>>;
  setPayEquipmentErrors(value: Partial<Record<EquipmentRole, string>>): void;
  setPayAutoPicking(value: boolean): void;
  setNfcNotice(value: PayNotice | null): void;
  setNfcPermission(value: PermissionState | null): void;
  onInteraction(): void;
  routeSticker(code: EquipmentCode): Promise<void>;
  requestPayUpdate(): void;
}

export class TillDeviceEquipment {
  constructor(private readonly callbacks: TillDeviceEquipmentCallbacks) {}

  readonly #orders = new EquipmentPoll<GuestOrder[] | undefined>({
    live: () => this.callbacks.live(),
    read: async (signal) => {
      try {
        return await this.callbacks.api().getGuestOrders({ signal });
      } catch (error) {
        const code = (error as { code?: string } | undefined)?.code;
        if (code === "device.forbidden_action" || code === "permission.denied") return undefined;
        throw error;
      }
    },
    onEquipment: (orders) => this.callbacks.setGuestOrders(orders),
    onRefused: () => this.callbacks.setGuestOrders(),
  });

  startPoll(): void {
    this.#equipmentPoll.start();
    this.syncOrders();
  }

  syncOrders(): void {
    if (!this.#equipmentPoll.running) return;
    if (this.callbacks.takesOrders()) this.#orders.start(true);
    else if (this.#orders.running) {
      this.#orders.stop();
      this.callbacks.setGuestOrders();
    }
  }

  orderAnswered(): void {
    this.#orders.cancelReads();
  }

  refreshOrderAlerts(): void {
    this.#pinScreenPoll.refresh();
    this.#orders.refresh();
  }

  stopPoll(): void {
    this.#equipmentPoll.stop();
    this.#orders.stop();
    this.callbacks.setGuestOrders();
  }

  invalidateReads(): void {
    this.#equipmentChanged++;
  }

  stopNfc(): void {
    this.#equipmentNfc.stop();
  }

  clearPendingNfc(): void {
    this.#pendingNfc = undefined;
  }

  get nfcUnavailable(): boolean {
    return this.#equipmentNfc.unavailable;
  }

  pickUpPendingSticker(): void {
    const code = this.#pendingNfc;
    this.#pendingNfc = undefined;
    if (code !== undefined) void this.pickUpSticker(code);
  }

  /** Numbers each equipment read when sent, so a slower earlier read cannot replace the notices a
   * later one brought. */
  #noticeReadsSent = 0;
  #noticeReadApplied = 0;
  /** Equipment choices are sent one at a time, each once the one before has answered or been cut
   * off, so each answer is newer than the one before. A choice with no answer within
   * `TABLE_REQUEST_LIMIT_MS` is cut off, so it cannot hold back the picks after it; a cut-off
   * request may still reach the server after later ones, so the server stores this tab's choices
   * in the order they were picked only while every choice answers. */
  #equipmentQueue: Promise<unknown> = Promise.resolve();
  /** Equipment changes sent or queued and not yet ended; while any is out a handheld takes no
   * payment. */
  #equipmentWaiting = 0;
  /** Reads of the equipment sent because a change's answer was set aside or may be out of date;
   * until one ends, what the device shows may not be what the server holds. */
  #equipmentRereads = 0;
  /** Each field's latest sheet pick; only that pick's failure is shown under the field. */
  #payEquipmentPicks = noEquipmentPicks();
  /** Whether this device has had a reader in this page. Not stored and not reset by logout: it
   * describes the page, not the person (design default 18). */
  #hadReader = false;
  /** What this page saw happen to the reader it last had; kept until it has a ready one again. */
  #readerLoss: ReaderLoss | null = null;
  #paySheetOpenings = 0;
  /** A refusal is shown only in the dialog opening it was picked in. */
  #equipmentOpenings = 0;
  /** When a read of the equipment and a choice were out at once, either answer may be the older, so
   * the one that comes back second is not shown: a choice's answer when a read came back while it
   * was out, a read when a choice answered while it was out. A choice that failed with no HTTP
   * status may have been stored too. The equipment is then read again once no choice waits, unless
   * a later choice's answer is shown first; that read is tried once, and if it fails the next
   * choice's answer or the next opening reads again. */
  #equipmentReads = 0;
  #equipmentChanged = 0;
  #equipmentReadsSent = 0;
  #equipmentReadHeld = 0;
  #equipmentStale = false;
  readonly #equipmentPoll = new EquipmentPoll({
    live: () => this.callbacks.live(),
    // The counts are taken before the read is sent, so an answer a change or a later read
    // overtook is set aside.
    read: async (signal) => ({
      changed: this.#equipmentChanged,
      sent: ++this.#equipmentReadsSent,
      equipment: await this.#readDeviceEquipment(signal),
    }),
    onEquipment: ({ changed, sent, equipment }) => {
      if (changed === this.#equipmentChanged && this.#equipmentWaiting === 0)
        this.#holdIfLatest(sent, equipment);
    },
  });
  #pinDeviceId?: string;
  get pinDeviceId() {
    return this.#pinDeviceId;
  }

  /** The box still needs this device’s clock while nobody is signed in. */
  readonly #pinScreenPoll = new EquipmentPoll({
    live: () => this.callbacks.live(),
    read: (signal) => this.callbacks.api().getDeviceEquipment({ signal }),
    onEquipment: (read) => {
      if (read.formFactor === "kds" && read.deviceId === this.#pinDeviceId) {
        this.callbacks.openKitchen();
        return;
      }
      this.callbacks.setWaitingTables(read.waitingTables ?? []);
      this.callbacks.setPinClockNotice(waitingStartNotice(this.callbacks.pinClockNotice(), read));
      this.callbacks.setPinNotices(
        nextNotices(this.callbacks.pinNotices(), read).filter(
          (notice) =>
            (notice.owner === "box" &&
              (notice.code === "storage.disk_full" || notice.code === "storage.space_low")) ||
            (notice.owner === "box-mode" && notice.code === "box.safe_mode") ||
            (notice.owner === "box-cloud" && notice.code === "venue.sells_elsewhere") ||
            (notice.owner === "office-invoices" && notice.code === "invoice_delivery.office_print"),
        ),
      );
    },
    onRefused: () => {
      this.callbacks.setWaitingTables([]);
      this.callbacks.setPinClockNotice(undefined);
      this.callbacks.setPinNotices([]);
    },
  });
  startPinScreenPoll(retryDeviceId?: string): void {
    // Boot clears the identity before reading it. Keep the prior id only for matching poll replies.
    const deviceId = this.callbacks.deviceId() ?? retryDeviceId;
    if (deviceId !== undefined && !this.callbacks.deviceMode() && !this.#equipmentPoll.running) {
      this.#pinDeviceId = deviceId;
      this.#pinScreenPoll.start(false, retryDeviceId === undefined);
    }
  }

  stopPinScreenPoll(): void {
    this.#pinDeviceId = undefined;
    this.#pinScreenPoll.stop();
    this.callbacks.setWaitingTables();
    this.callbacks.setPinClockNotice(undefined);
    if (this.callbacks.pinNotices().length > 0) this.callbacks.setPinNotices([]);
  }
  #pendingNfc?: EquipmentCode;
  readonly #equipmentNfc = new EquipmentNfc(
    (code) => {
      if (!this.callbacks.operatorName() && !this.callbacks.loginPending()) return;
      if (code === null)
        this.callbacks.setNfcNotice({ message: t("equipment.nfc_not_ours"), tone: "refusal" });
      else {
        this.callbacks.onInteraction();
        if (this.callbacks.loginPending()) this.#pendingNfc = code;
        else void this.callbacks.routeSticker(code);
      }
    },
    () => {
      if (!this.callbacks.operatorName() && !this.callbacks.loginPending()) return;
      this.callbacks.setNfcNotice({ message: t("equipment.nfc_read_error"), tone: "refusal" });
    },
    () => {
      this.callbacks.setNfcNotice({ message: t("equipment.nfc_unavailable"), tone: "refusal" });
    },
    (state) => {
      if (state === "granted" && this.#nfcAsked && this.callbacks.paySheetKey() !== undefined)
        this.callbacks.setNfcNotice({ message: t("equipment.nfc_hint"), tone: "info" });
      if (state !== "prompt") this.#nfcAsked = false;
      this.callbacks.setNfcPermission(state);
    },
  );
  /** Set by a press of the sheet's NFC button, so only the grant it asked for shows the hint. */
  #nfcAsked = false;

  askNfc(): void {
    this.#nfcAsked = true;
    void this.#equipmentNfc.requestScan();
  }

  syncNfc(): void {
    if (
      this.callbacks.isConnected() &&
      !this.callbacks.equipmentOpen() &&
      document.visibilityState === "visible"
    )
      void this.#equipmentNfc.start();
    else this.#equipmentNfc.stop();
  }

  async pickUpSticker(code: EquipmentCode): Promise<void> {
    const name = stickerName(
      code,
      this.callbacks.deviceEquipment(),
      this.callbacks.equipmentFlags(),
    );
    if (name === null) {
      this.callbacks.setNfcNotice({
        message: t("equipment.scan_not_available"),
        tone: "refusal",
        scanUnavailable: true,
      });
      return;
    }
    // A reader counts now, for the opening auto-pick; a printer clears the fields its answer set.
    if (code.kind === "reader") {
      this.#payEquipmentPicks.card_terminal++;
      this.setPayEquipmentError("card_terminal", null);
    }
    const context = { session: this.callbacks.operatorSession(), name };
    await this.onEquipmentChange(
      new CustomEvent<EquipmentChange>("equipment-change", {
        detail: { kind: code.kind, selection: { id: code.id }, via: "scan" },
      }),
      context,
    );
  }
  /** Reads the equipment again first, so a profile list changed since boot is offered; a failed
   * read opens on the equipment last known. */
  async open(): Promise<void> {
    if (this.callbacks.operatorName() === "") return;
    const session = this.callbacks.operatorSession();
    this.#equipmentOpenings++;
    await this.readEquipment();
    if (session !== this.callbacks.operatorSession()) return;
    this.callbacks.setEquipmentError(null);
    this.callbacks.setEquipmentOpen(true);
  }
  /** Notices can apply even when a later choice has overtaken the equipment answer. */
  async #readDeviceEquipment(signal?: AbortSignal): Promise<DeviceEquipmentRead> {
    const sent = ++this.#noticeReadsSent;
    const session = this.callbacks.operatorSession();
    const read = await this.callbacks.api().getDeviceEquipment({ signal });
    if (session === this.callbacks.operatorSession() && sent > this.#noticeReadApplied) {
      this.#noticeReadApplied = sent;
      this.callbacks.setStaffNotices(nextNotices(this.callbacks.staffNotices(), read));
      this.callbacks.setCheckTimeOffered(checkTimeOffered(read, this.callbacks.checkTimeOffered()));
      this.callbacks.setPaymentsWait(pausingNotice(nextNotices([], read)) !== undefined);
      if (pausingNotice(this.callbacks.staffNotices()) === undefined)
        this.callbacks.setPaymentsPausedOpen(false);
    }
    return read;
  }

  /** Whether the device answered; either way the equipment held is shown. */
  async readEquipment(signal?: AbortSignal): Promise<boolean> {
    const changed = this.#equipmentChanged;
    const sent = ++this.#equipmentReadsSent;
    let answered = true;
    try {
      const read = await this.#readDeviceEquipment(signal);
      if (changed === this.#equipmentChanged) {
        this.#holdIfLatest(sent, read);
      } else {
        this.#equipmentReads++;
        this.#equipmentStale = true;
      }
    } catch {
      answered = false;
    }
    // No retry while the server does not answer: the next choice's answer or opening reads again.
    if (answered) await this.#rereadIfStale();
    return answered;
  }

  /** A read cut off after the request limit counts as failed, so a server that never answers can
   * neither hold payments nor keep the sheet's row shut. */
  async readEquipmentBounded(): Promise<boolean> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      return await this.readEquipment(limit.signal);
    } finally {
      limit.done();
    }
  }

  /** Cleared while the read is out, so a second caller does not read too. */
  async #rereadIfStale(): Promise<void> {
    if (this.#equipmentWaiting > 0 || !this.#equipmentStale) return;
    this.#equipmentStale = false;
    this.#equipmentRereads++;
    this.#equipmentCounted();
    try {
      if (!(await this.readEquipmentBounded())) this.#equipmentStale = true;
    } finally {
      this.#equipmentRereads--;
      this.#equipmentCounted();
      this.#endSavingIfSettled();
    }
  }

  /** While a pay sheet may be drawn, every count redraws it: a change's answer can move the reader
   * line the sheet shows (#readerLoss), which is not state. */
  #equipmentCounted(): void {
    this.callbacks.setEquipmentBusy(this.#equipmentWaiting > 0 || this.#equipmentRereads > 0);
    this.callbacks.requestPayUpdate();
  }

  /** Called after any follow-up read has been started, which counts itself before its first await. */
  #endSavingIfSettled(): void {
    if (this.#equipmentWaiting === 0 && this.#equipmentRereads === 0)
      this.callbacks.setPayEquipmentSaving(null);
  }

  /** Holds read number `sent` unless a read sent after it has been held already. */
  #holdIfLatest(sent: number, equipment: DeviceEquipment): void {
    if (sent < this.#equipmentReadHeld) return;
    this.#equipmentReadHeld = sent;
    this.#holdEquipment(equipment);
  }

  #holdEquipment(equipment: DeviceEquipment): void {
    this.#equipmentReads++;
    this.#readerLoss = readerLoss(this.callbacks.deviceEquipment(), equipment) ?? this.#readerLoss;
    this.#noteReader(equipment);
    if (this.callbacks.operatorName() !== "")
      this.callbacks.setEquipmentTaken(
        takenFrom(this.callbacks.deviceEquipment(), equipment) ?? this.callbacks.equipmentTaken(),
      );
    this.callbacks.setDeviceEquipment(equipment);
  }

  #noteReader(equipment: DeviceEquipment): void {
    if (equipment.roles.some((role) => role.role === "card_terminal" && role.resolved !== null))
      this.#hadReader = true;
    if (payReaderOf(equipment).kind === "ready") this.#readerLoss = null;
  }

  payReaderReason(): { line: string; hint: string | null } | null {
    if (this.callbacks.fixedPayReader() !== null) return null;
    return readerReasonOf(payReaderOf(this.callbacks.deviceEquipment()), this.#readerLoss);
  }

  retrySheetEquipment?: () => Promise<boolean>;

  /** The sheet's opening read; once it answers, a device that has had no reader picks up the one
   * free reader it is offered, through the same request as a list pick (design default 18), while
   * `idle` says the Pay that opened is still open with nothing being sent or locked, and no payment
   * was started while the read was out. */
  async readForSheet(idle: () => boolean): Promise<void> {
    const opening = ++this.#paySheetOpenings;
    this.retrySheetEquipment = undefined;
    const picks = this.#payEquipmentPicks.card_terminal;
    const payments = this.callbacks.paymentsStarted();
    this.callbacks.setPayAutoPicking(this.#autoPickCandidate() !== null);
    const answered = await this.readEquipmentBounded();
    if (opening !== this.#paySheetOpenings) return;
    if (!answered && this.callbacks.deviceEquipment() === null) {
      // Retrying only reads. Auto-picking belongs to the opening.
      this.retrySheetEquipment = () => this.readEquipmentBounded();
      this.callbacks.requestPayUpdate();
    }
    // A change out or a pick of the reader made since the opening has the waiter's say instead.
    const id =
      answered &&
      idle() &&
      payments === this.callbacks.paymentsStarted() &&
      this.#equipmentWaiting === 0 &&
      picks === this.#payEquipmentPicks.card_terminal
        ? this.#autoPickCandidate()
        : null;
    if (id === null) {
      this.callbacks.setPayAutoPicking(false);
      return;
    }
    this.callbacks.setPayAutoPicking(true);
    await this.onPayEquipmentPick({ role: "card_terminal", id, takeOver: false });
    if (opening === this.#paySheetOpenings) this.callbacks.setPayAutoPicking(false);
  }

  #autoPickCandidate(): string | null {
    return offersRole(this.callbacks.equipmentFlags(), "card_terminal") &&
      this.callbacks.fixedPayReader() === null
      ? autoPickReader(this.callbacks.deviceEquipment(), this.#hadReader)
      : null;
  }
  onEquipmentChange(
    event: CustomEvent<EquipmentChange>,
    nfc?: { session: number; name: string },
    sheet?: { role: EquipmentRole; sheet: string; pick: number },
  ): Promise<DeviceEquipment | { error: string } | undefined> {
    const opening = this.#equipmentOpenings;
    this.#equipmentWaiting++;
    this.#equipmentCounted();
    const step = () => this.#switchEquipment(event.detail, opening, nfc, sheet);
    const run = this.#equipmentQueue.then(step, step);
    this.#equipmentQueue = run;
    return run;
  }

  /** A refusal stays shown until the next choice answers: clearing it before the request
   * re-renders the list, dropping the retried pick while the request is in flight. */
  async #switchEquipment(
    change: EquipmentChange,
    opening: number,
    nfc?: { session: number; name: string },
    sheet?: { role: EquipmentRole; sheet: string; pick: number },
  ): Promise<DeviceEquipment | { error: string } | undefined> {
    const current = () =>
      nfc === undefined ||
      (this.callbacks.isConnected() &&
        nfc.session === this.callbacks.operatorSession() &&
        this.callbacks.operatorName() !== "");
    if (!current()) {
      this.#equipmentWaiting--;
      this.#equipmentCounted();
      void this.#rereadIfStale();
      this.#endSavingIfSettled();
      return;
    }
    const reads = this.#equipmentReads;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const stored = await this.callbacks
        .api()
        .setDeviceEquipment(change, { signal: limit.signal });
      this.#equipmentChanged++;
      this.#noteReader(stored);
      if (!current()) {
        this.#equipmentStale = true;
        return;
      }
      if (opening === this.#equipmentOpenings) this.callbacks.setEquipmentError(null);
      if (reads === this.#equipmentReads) {
        this.#equipmentStale = false;
        this.callbacks.setDeviceEquipment(stored);
      } else {
        this.#equipmentStale = true;
      }
      if (nfc !== undefined) {
        this.callbacks.setNfcNotice({
          message: pickedUpMessage(change, stored, nfc.name),
          tone: "info",
        });
        for (const role of printerRolesSet(change, stored)) this.setPayEquipmentError(role, null);
      }
      return stored;
    } catch (error) {
      if (!current()) {
        this.#equipmentStale = true;
        return;
      }
      const { code, field, status } = (error ?? {}) as {
        code?: unknown;
        field?: unknown;
        status?: unknown;
      };
      // An error with no HTTP status is not a refusal, so the server may have stored the choice;
      // after a held or busy refusal the list is read again, so it shows the holder or the payment,
      // and after a printer.not_found or reader.not_found one, so an item deleted elsewhere drops
      // out of it.
      if (
        typeof status !== "number" ||
        code === "device.equipment_held" ||
        code === "reader.payment_in_progress" ||
        code === "printer.not_found" ||
        code === "reader.not_found"
      )
        this.#equipmentStale = true;
      if (opening === this.#equipmentOpenings) {
        this.callbacks.setEquipmentError({
          code: typeof code === "string" ? code : "server.internal",
          ...(typeof field === "string" ? { field } : {}),
        });
      }
      if (nfc !== undefined)
        this.callbacks.setNfcNotice({
          message: codeMessage(typeof code === "string" ? code : "server.internal"),
          tone: "refusal",
        });
      if (
        sheet !== undefined &&
        sheet.sheet === this.callbacks.paySheetKey() &&
        sheet.pick === this.#payEquipmentPicks[sheet.role]
      )
        this.setPayEquipmentError(
          sheet.role,
          typeof status !== "number"
            ? t("pay_equipment.not_saved")
            : codeMessage(typeof code === "string" ? code : "server.internal"),
        );
      return {
        error:
          typeof status === "number"
            ? codeMessage(typeof code === "string" ? code : "server.internal")
            : t("pay_equipment.not_saved"),
      };
    } finally {
      limit.done();
      this.#equipmentWaiting--;
      this.#equipmentCounted();
      // The device can keep a choice after its operator leaves; refresh without their notice.
      void this.#rereadIfStale();
      this.#endSavingIfSettled();
    }
  }
  setPayEquipmentError(role: EquipmentRole, message: string | null): void {
    this.callbacks.setPayEquipmentErrors(
      withRoleError(this.callbacks.payEquipmentErrors(), role, message),
    );
  }

  async onPayEquipmentPick({ role, id, takeOver }: PayEquipmentPick): Promise<void> {
    const sheet = this.callbacks.paySheetKey();
    if (sheet === undefined) return;
    this.callbacks.setPayEquipmentSaving({ role, id });
    this.setPayEquipmentError(role, null);
    await this.onEquipmentChange(
      new CustomEvent<EquipmentChange>("equipment-change", {
        detail: { role, selection: { id }, via: "list", takeOver },
      }),
      undefined,
      { role, sheet, pick: ++this.#payEquipmentPicks[role] },
    );
  }
}
