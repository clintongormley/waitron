import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalDeliveryIntent, parseInvoiceSave } from "@waitron/shared";
import type {
  DeliveryResult,
  DocumentOffers,
  InvoiceSaveResult,
  OperationResult,
  RoutingOrigin,
} from "@waitron/shared";
import { DocumentDeliveryRecovery } from "./document-delivery-recovery.js";
import {
  DocumentPrinterForm,
  type DocumentDeliveryApi,
  type InvoiceChoiceApi,
} from "./document-printer-form.js";
const origin: RoutingOrigin = {
  applianceId: "20000000-0000-4000-8000-000000000001",
  nodeId: "20000000-0000-4000-8000-000000000002",
  recoveryEpoch: "20000000-0000-4000-8000-000000000003",
};
const saleId = "20000000-0000-4000-8000-000000000004";
const a = "20000000-0000-4000-8000-000000000005";
const b = "20000000-0000-4000-8000-000000000006";
const deviceId = "20000000-0000-4000-8000-000000000007";
const profileId = "20000000-0000-4000-8000-000000000008";
function offers(overrides: Partial<DocumentOffers> = {}): DocumentOffers {
  return {
    origin,
    applianceId: origin.applianceId,
    saleId,
    invoiceType: "F1",
    invoiceNumber: "F/1042",
    documents: ["receipt", "invoice"],
    languages: ["es"],
    language: "es",
    context: { surface: "dashboard", deviceId: null, profileId: null },
    designation: "duplicate",
    printers: [
      { id: a, name: "Bar", kind: "receipt" },
      { id: b, name: "Office", kind: "a4" },
    ],
    chosenPrinterId: null,
    defaultPrinterId: null,
    invoiceRevision: null,
    actions: { print: true, email: true, replacesAttemptId: null, retryAttemptId: null },
    ...overrides,
  };
}
function result(key: string, overrides: Partial<DeliveryResult> = {}): DeliveryResult {
  return {
    origin,
    applianceId: origin.applianceId,
    requestKey: key,
    saleId,
    document: "receipt",
    designation: "duplicate",
    acceptanceOrder: "1",
    printerId: a,
    work: { kind: "receipt-job", id: crypto.randomUUID() },
    auditId: null,
    ...overrides,
  };
}
function seat(overrides: Partial<DocumentDeliveryApi> = {}): DocumentDeliveryApi {
  return {
    inventory: async () => [],
    recover: async () => ({ state: "fenced", code: "document_delivery.request_unavailable" }),
    acknowledge: async () => {},
    prepare: async () => ({ state: "prepared" }),
    accept: async (operation) => ({ state: "accepted", result: result(operation.key) }),
    ...overrides,
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const stores: DocumentDeliveryRecovery[] = [];
async function form(document: "receipt" | "invoice" = "receipt") {
  const recovery = await DocumentDeliveryRecovery.open(origin.applianceId);
  stores.push(recovery);
  await recovery.qualifyOrigin(origin);
  return { recovery, model: new DocumentPrinterForm(recovery, document) };
}
afterEach(async () => {
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) store?.close();
  await new Promise<void>((resolve, reject) => {
    const q = indexedDB.deleteDatabase("waitron-document-routing-v1");
    q.onsuccess = () => resolve();
    q.onerror = () => reject(q.error);
    q.onblocked = () => reject(new Error("database left open"));
  });
});

describe("document selection", () => {
  it("preselects eligible dashboard memory, else sole offer, else requires a deliberate choice", async () => {
    const { model } = await form();
    model.open(offers(), b);
    expect(model.printerId).toBe(b);
    model.open(offers(), null);
    expect(model.printerId).toBeNull();
    expect(model.canPrint).toBe(false);
    expect(model.unavailablePreference).toBe(false);
    model.open(offers({ printers: [offers().printers[0]!] }), b);
    expect(model.printerId).toBe(a);
    expect(model.unavailablePreference).toBe(true);
  });
  it("device Invoice uses saved choice then profile default, never sole-offer or dashboard memory fallback", async () => {
    const { model } = await form("invoice");
    const context = { surface: "till", deviceId, profileId } as const;
    model.open(offers({ context, chosenPrinterId: a, defaultPrinterId: b }), b);
    expect(model.printerId).toBe(a);
    model.open(offers({ context, chosenPrinterId: crypto.randomUUID(), defaultPrinterId: b }), a);
    expect(model.printerId).toBe(b);
    model.open(offers({ context, printers: [offers().printers[0]!] }), a);
    expect(model.printerId).toBeNull();
  });
  it("device Receipt consumes only effective Equipment choice, including switched-off chosen Receipt", async () => {
    const { model } = await form();
    const context = { surface: "till", deviceId, profileId } as const;
    model.open(offers({ context, chosenPrinterId: a, defaultPrinterId: b }), b);
    expect(model.printerId).toBe(a);
    model.open(
      offers({
        context,
        chosenPrinterId: a,
        defaultPrinterId: null,
        printers: [offers().printers[1]!],
      }),
      b,
    );
    expect(model.printerId).toBeNull();
  });
  it("keeps selection by id on reorder and requires reselection when withdrawn even with one remaining", async () => {
    const { model } = await form();
    model.open(offers(), a);
    model.applyOffers(offers({ printers: [...offers().printers].reverse() }));
    expect(model.printerId).toBe(a);
    model.applyOffers(offers({ printers: [offers().printers[1]!] }));
    expect(model.printerId).toBeNull();
    expect(model.selectionWithdrawn).toBe(true);
    model.selectPrinter(b);
    expect(model.printerId).toBe(b);
  });
  it("distinguishes loading, failed read and empty read; refresh never selects the returned sole printer", async () => {
    const { model } = await form();
    const token = model.beginLoad();
    expect(model.state).toBe("loading");
    model.readFailed(token);
    expect(model.state).toBe("read-failed");
    model.open(offers({ printers: [] }), null);
    expect(model.state).toBe("empty");
    expect(model.canPrint).toBe(false);
    model.applyOffers(offers({ printers: [offers().printers[0]!] }));
    expect(model.state).toBe("ready");
    expect(model.printerId).toBeNull();
  });
  it("selection, refusal, cancellation and empty offers never change accepted browser memory", async () => {
    const { model, recovery } = await form();
    await recovery.rememberAccepted(result(crypto.randomUUID()));
    const token = model.open(offers(), a);
    model.selectPrinter(b);
    await model.applyResult({ state: "refused", code: "printer.unavailable" }, token);
    model.close();
    model.open(offers({ printers: [] }), null);
    expect(await recovery.readPreference("receipt")).toBe(a);
  });
  it("freezes every submitted fact and cannot submit without recovered identity", async () => {
    const { model } = await form();
    const view = offers();
    model.open(view, a);
    expect(() => model.freezeIntent()).toThrow("recovery");
    await model.recover(seat());
    const intent = model.freezeIntent();
    view.printers[0]!.id = b;
    view.context.deviceId = deviceId;
    expect(intent).toEqual({
      medium: "print",
      origin,
      applianceId: origin.applianceId,
      saleId,
      document: "receipt",
      printerId: a,
      language: "es",
      context: { surface: "dashboard", deviceId: null, profileId: null },
      shownDesignation: "duplicate",
      replacesAttemptId: null,
    });
  });
});

describe("explicit document operation", () => {
  it("persists before prepare, sends the same key to accept and remembers acceptance before acknowledgement", async () => {
    const { model, recovery } = await form();
    const calls: unknown[] = [];
    let acceptedKey = "";
    const api = seat({
      prepare: async (operation, intent) => {
        calls.push(["prepare", operation, intent]);
        expect(recovery.canSubmit({ kind: "sale", id: saleId })).toBe(false);
        return { state: "prepared" };
      },
      accept: async (operation) => {
        acceptedKey = operation.key;
        calls.push(["accept", operation]);
        return { state: "accepted", result: result(operation.key) };
      },
      acknowledge: async () => {
        calls.push(["ack", await recovery.readPreference("receipt")]);
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    expect(model.state).toBe("accepted");
    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual(["prepare", { origin, key: acceptedKey }, model.intent]);
    expect(calls[1]).toEqual(["accept", { origin, key: acceptedKey }]);
    expect(calls[2]).toEqual(["ack", a]);
    model.statusUnavailable();
    expect(model.state).toBe("status-unavailable");
    expect(await recovery.readPreference("receipt")).toBe(a);
    expect(() => model.freezeIntent()).toThrow();
  });
  it("holds unknown acceptance until same-key fencing and never blindly accepts during recovery", async () => {
    const { model } = await form();
    let key = "";
    let accepts = 0;
    const resolutions: unknown[] = [];
    const api = seat({
      accept: async (operation) => {
        key = operation.key;
        accepts++;
        throw new Error("lost response");
      },
      recover: async (...args) => {
        resolutions.push(args);
        return { state: "fenced", code: "document_delivery.request_unavailable" };
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    await model.recover(api);
    expect(resolutions).toEqual([[{ origin, key }, { kind: "sale", id: saleId }, "fence"]]);
    expect(accepts).toBe(1);
    expect(model.canPrint).toBe(true);
  });
  it("retains late print acceptance without applying it to a reopened or logged-out form", async () => {
    const { model, recovery } = await form();
    const delayed = deferred<OperationResult<DeliveryResult>>();
    let key = "";
    const api = seat({
      accept: async (operation) => {
        key = operation.key;
        return delayed.promise;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.close();
    model.open(offers({ saleId: b }), null);
    delayed.resolve({ state: "accepted", result: result(key) });
    await sending;
    expect(model.state).toBe("ready");
    expect(model.printerId).toBeNull();
    expect(await recovery.readPreference("receipt")).toBe(a);
  });
  it("old opening read and recovery cannot release the new opening gate", async () => {
    const { model } = await form();
    const inventory = deferred<[]>();
    const api = seat({ inventory: async () => inventory.promise });
    const old = model.open(offers(), a);
    const recovering = model.recover(api);
    model.close();
    model.open(offers({ saleId: b }), null);
    model.readFailed(old);
    model.applyOffers(offers(), old);
    inventory.resolve([]);
    await recovering;
    expect(model.saleId).toBe(b);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
  });
  it("accepted preparation replay never dispatches acceptance a second time", async () => {
    const { model } = await form();
    let accepts = 0;
    const api = seat({
      prepare: async (operation) => ({ state: "accepted", result: result(operation.key) }),
      accept: async () => {
        accepts++;
        throw new Error("duplicate");
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    expect(model.state).toBe("accepted");
    expect(accepts).toBe(0);
  });
  it("failed operation durability prevents any prepare or acceptance", async () => {
    const { model, recovery } = await form();
    let sends = 0;
    const api = seat({
      prepare: async () => {
        sends++;
        return { state: "prepared" };
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(() => {
      throw new Error("quota");
    });
    await model.submit(api);
    expect(sends).toBe(0);
    expect(recovery.identityWarning).toBe(true);
    expect(model.canPrint).toBe(false);
  });
});

describe("Invoice Equipment save", () => {
  it("holds Print while selection save is unknown and preserves saved choice when refresh fails", async () => {
    const { model } = await form("invoice");
    let saveId = "";
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async (operation) => ({
        state: "accepted",
        result: {
          origin,
          saveId: operation.key,
          deviceId,
          revision: 2,
          chosenId: b,
          resolvedId: b,
        },
      }),
      acknowledge: async () => {},
      prepare: async (save) => {
        saveId = save.saveId;
        return { state: "prepared" };
      },
      accept: async () => {
        throw new Error("lost save response");
      },
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 1,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(saveId).not.toBe("");
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    await model.recoverInvoice(api);
    expect(model.printerId).toBe(b);
    expect(model.canPrint).toBe(true);
    model.readFailed(model.generation);
    expect(model.printerId).toBe(b);
    expect(model.savedRefreshUnavailable).toBe(true);
  });
  it("restores authoritative prior choice after definitive save refusal and allows valid Print", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async () => ({ state: "refused", code: "printer.unavailable" }),
      accept: async () => {
        throw new Error("must not accept");
      },
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.printerId).toBe(a);
    expect(model.refusal).toBe("printer.unavailable");
    expect(model.canPrint).toBe(true);
  });
  it("late save after opening another sale is retained without changing its selection or gate", async () => {
    const { model } = await form("invoice");
    const delayed = deferred<OperationResult<InvoiceSaveResult>>();
    let key = "";
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async (save) => {
        key = save.saveId;
        return { state: "prepared" };
      },
      accept: async () => delayed.promise,
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.open(offers({ saleId: b }), a);
    delayed.resolve({
      state: "accepted",
      result: { origin, saveId: key, deviceId, revision: 1, chosenId: b, resolvedId: b },
    });
    await saving;
    expect(model.saleId).toBe(b);
    expect(model.printerId).toBe(a);
    expect(model.canPrint).toBe(false);
  });
});

describe("late protocol boundaries", () => {
  it("closing before preparation returns leaves recovery work but never sends acceptance", async () => {
    const { model, recovery } = await form();
    const prepared = deferred<OperationResult<DeliveryResult>>();
    let prepares = 0;
    let accepts = 0;
    const api = seat({
      prepare: async () => {
        prepares++;
        return prepared.promise;
      },
      accept: async (operation) => {
        accepts++;
        return { state: "accepted", result: result(operation.key) };
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(prepares).toBe(1));
    model.close();
    prepared.resolve({ state: "prepared" });
    await sending;
    expect(accepts).toBe(0);
    expect(await recovery.readPreference("receipt")).toBeNull();
    model.open(offers(), a);
    await model.recover(api);
    expect(model.canPrint).toBe(true);
  });
  it("acknowledgement failure keeps accepted state and a recoverable result", async () => {
    const { model, recovery } = await form();
    const acceptedWork = crypto.randomUUID();
    const api = seat({
      accept: async (operation) => ({
        state: "accepted",
        result: result(operation.key, { work: { kind: "receipt-job", id: acceptedWork } }),
      }),
      acknowledge: async () => {
        throw new Error("offline");
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    await model.submit(api);
    expect(model.state).toBe("accepted");
    expect(model.canPrint).toBe(false);
    expect(await recovery.readPreference("receipt")).toBe(a);
    await model.recover(
      seat({
        recover: async (operation) => ({
          state: "accepted",
          result: result(operation.key, { work: { kind: "receipt-job", id: acceptedWork } }),
        }),
      }),
    );
    expect(model.state).toBe("accepted");
  });
  it("unknown device Invoice save blocks a reopened form before another selection can print", async () => {
    const { model, recovery } = await form("invoice");
    const pending = {
      kind: "invoice-save",
      operation: { origin, key: crypto.randomUUID() },
      subjectId: deviceId,
      fingerprint: "a".repeat(64),
    } as const;
    await recovery.retainOperation(pending);
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    const api = seat({
      inventory: async (_origin, subject) => {
        if (subject.kind === "device") throw new Error("save history unavailable");
        return [];
      },
    });
    await model.recover(api);
    expect(model.canPrint).toBe(false);
  });
  it("a fenced unknown Invoice save restores the prior choice and permits explicit Print", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async () => ({ state: "prepared" }),
      accept: async () => {
        throw new Error("offline");
      },
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.state).toBe("unknown");
    await model.recoverInvoice(api);
    expect(model.printerId).toBe(a);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(true);
  });
  it("device Invoice selection cannot bypass its confirmed Equipment save", async () => {
    const { model } = await form("invoice");
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    model.selectPrinter(b);
    expect(model.canPrint).toBe(false);
  });
  it("a saved Invoice choice does not hide an unknown later save", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async () => ({ state: "prepared" }),
      accept: async (operation) => ({
        state: "accepted",
        result: {
          origin,
          saveId: operation.key,
          deviceId,
          revision: 1,
          chosenId: b,
          resolvedId: b,
        },
      }),
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.printerId).toBe(b);
    await model.saveInvoice(a, {
      ...api,
      accept: async () => {
        throw new Error("offline");
      },
    });
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
  });
});

describe("offer refresh and unavailable protocol states", () => {
  it("a freshly constructed form reports nothing loaded and nothing chosen", async () => {
    const { model } = await form();
    expect(model.state).toBe("loading");
    expect(model.printerId).toBeNull();
    expect(model.unavailablePreference).toBe(false);
    expect(model.selectionWithdrawn).toBe(false);
    expect(model.refusal).toBeNull();
    expect(model.savedRefreshUnavailable).toBe(false);
    expect(model.saleId).toBeNull();
    expect(model.intent).toBeNull();
    expect(model.canPrint).toBe(false);
  });
  it.each([
    ["applianceId", (o: DocumentOffers): DocumentOffers => ({ ...o, applianceId: b })],
    [
      "origin.nodeId",
      (o: DocumentOffers): DocumentOffers => ({ ...o, origin: { ...o.origin, nodeId: b } }),
    ],
    [
      "origin.recoveryEpoch",
      (o: DocumentOffers): DocumentOffers => ({ ...o, origin: { ...o.origin, recoveryEpoch: b } }),
    ],
    [
      "context.surface",
      (o: DocumentOffers): DocumentOffers => ({
        ...o,
        context: { surface: "till", deviceId, profileId },
      }),
    ],
    [
      "context.deviceId",
      (o: DocumentOffers): DocumentOffers => ({
        ...o,
        context: { surface: "dashboard", deviceId: b, profileId },
      }),
    ],
    [
      "context.profileId",
      (o: DocumentOffers): DocumentOffers => ({
        ...o,
        context: { surface: "dashboard", deviceId, profileId: b },
      }),
    ],
  ])("a refresh that changes only %s is a new context", async (_field, change) => {
    const { model } = await form();
    const before = offers({
      context: { surface: "dashboard", deviceId, profileId },
      chosenPrinterId: a,
    });
    model.open(before, null);
    await model.recover(seat());
    expect(model.printerId).toBe(a);
    expect(model.canPrint).toBe(true);
    const generation = model.generation;
    model.applyOffers(change(before));
    expect(model.generation).toBe(generation + 1);
    expect(model.printerId).toBeNull();
    expect(model.selectionWithdrawn).toBe(true);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
  });
  it("a new authorized context invalidates the old selection and late acceptance callback", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    const generation = model.generation;
    model.applyOffers(offers({ saleId: b }));
    await model.applyResult({ state: "accepted", result: result(crypto.randomUUID()) }, generation);
    expect(model.saleId).toBe(b);
    expect(model.printerId).toBeNull();
    expect(model.selectionWithdrawn).toBe(true);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
  });
  it("unknown preparation or still-prepared acceptance remains recoverable without a new confirmation", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(seat({ accept: async () => ({ state: "prepared" }) }));
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    model.readFailed(model.generation);
    model.statusUnavailable();
    expect(model.state).toBe("unknown");
    model.applyOffers(offers({ printers: [] }));
    expect(model.state).toBe("unknown");
    await model.recover(seat());
    expect(model.state).toBe("empty");
    expect(model.canPrint).toBe(false);
  });
  it("invalid printer choices and unavailable reads never become executable", async () => {
    const { model } = await form();
    expect(model.saleId).toBeNull();
    await expect(model.recover(seat())).rejects.toThrow("offers");
    model.open(offers(), a);
    await model.recover(seat());
    model.selectPrinter(crypto.randomUUID());
    expect(model.printerId).toBe(a);
    model.readFailed(model.generation);
    model.selectPrinter(b);
    expect(model.printerId).toBe(a);
    expect(model.canPrint).toBe(false);
    model.applyOffers(offers({ printers: [] }));
    expect(model.state).toBe("empty");
    await model.applyResult(
      { state: "fenced", code: "document_delivery.request_unavailable" },
      model.generation,
    );
    expect(model.state).toBe("empty");
  });
  it("failed recovery remains unknown and a stale failed read cannot overwrite a new opening", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(
      seat({
        inventory: async () => {
          throw new Error("offline");
        },
      }),
    );
    expect(model.state).toBe("unknown");
    let fail!: (error: Error) => void;
    const old = model.recover(
      seat({
        inventory: async () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      }),
    );
    await vi.waitFor(() => expect(fail).toBeTypeOf("function"));
    model.open(offers({ saleId: b }), a);
    fail(new Error("offline"));
    await old;
    expect(model.state).toBe("ready");
    expect(model.saleId).toBe(b);
  });
  it("cannot start Invoice selection saves without a device, revision and eligible choice", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      ...seat(),
      prepare: async () => ({ state: "prepared" }),
      accept: async () => ({ state: "prepared" }),
    };
    model.open(offers(), a);
    await expect(model.saveInvoice(b, api)).rejects.toThrow("unavailable");
    model.open(offers({ invoiceRevision: 1 }), a);
    await expect(model.saveInvoice(b, api)).rejects.toThrow("device");
    model.open(
      offers({ context: { surface: "till", deviceId, profileId }, invoiceRevision: 1 }),
      null,
    );
    await expect(model.saveInvoice(crypto.randomUUID(), api)).rejects.toThrow("unavailable");
  });
  it("a still-prepared Invoice save holds selection until it can be reconciled", async () => {
    const { model } = await form("invoice");
    const api: InvoiceChoiceApi = {
      ...seat(),
      prepare: async () => ({ state: "prepared" }),
      accept: async () => ({ state: "prepared" }),
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    await model.saveInvoice(b, api);
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
  });
});

it("a reconciliation that is still prepared stays visibly unknown and cannot release Print", async () => {
  const { model } = await form();
  const api = seat({
    accept: async () => ({ state: "prepared" }),
    recover: async () => ({ state: "prepared" }),
  });
  model.open(offers(), a);
  await model.recover(api);
  await model.submit(api);
  expect(model.state).toBe("unknown");
  await model.recover(api);
  expect(model.state).toBe("unknown");
  expect(model.canPrint).toBe(false);
});

it("known acceptance recovered from inventory stays accepted when its acknowledgement is offline", async () => {
  const { model, recovery } = await form();
  const operation = { origin, key: crypto.randomUUID() };
  const accepted = result(operation.key);
  const api = seat({
    inventory: async () => [
      {
        operation,
        subjectId: saleId,
        fingerprint: "a".repeat(64),
        rememberPreference: true,
        outcome: { state: "accepted", result: accepted },
      },
    ],
    acknowledge: async () => {
      throw new Error("offline");
    },
  });
  model.open(offers(), a);
  await model.recover(api);
  expect(model.state).toBe("accepted");
  expect(model.canPrint).toBe(false);
  expect(await recovery.readPreference("receipt")).toBe(a);
});

describe("review: Invoice and stale callback races", () => {
  it("H1: another tab's unanswered device save holds Invoice Print", async () => {
    const { model } = await form("invoice");
    const other = await DocumentDeliveryRecovery.open(origin.applianceId);
    stores.push(other);
    await other.qualifyOrigin(origin);
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
    await other.retainOperation({
      kind: "invoice-save",
      operation: { origin, key: crypto.randomUUID() },
      subjectId: deviceId,
      fingerprint: "a".repeat(64),
    });
    await vi.waitFor(() => expect(model.canPrint).toBe(false));
  });
  it("H2: another recovery cannot confirm an Invoice selection that was never saved", async () => {
    const { model } = await form("invoice");
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    model.selectPrinter(b);
    expect(model.canPrint).toBe(false);
    await model.recover(seat());
    expect(model.canPrint).toBe(false);
  });
  it("H3: older accepted Invoice recovery cannot replace newer offered revision", async () => {
    const { model } = await form("invoice");
    const operation = { origin, key: crypto.randomUUID() };
    const api = seat({
      inventory: async (_origin, subject) =>
        subject.kind === "device"
          ? [
              {
                operation,
                subjectId: deviceId,
                fingerprint: "a".repeat(64),
                outcome: {
                  state: "accepted",
                  result: {
                    origin,
                    saveId: operation.key,
                    deviceId,
                    revision: 5,
                    chosenId: a,
                    resolvedId: a,
                  },
                },
              },
            ]
          : [],
    });
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: b,
        invoiceRevision: 7,
      }),
      null,
    );
    await model.recover(api);
    expect(model.printerId).toBe(b);
    expect(model.canPrint).toBe(true);
  });
  it("H4: late print acceptance is retained without acknowledgement after reopening the same sale", async () => {
    const { model, recovery } = await form();
    const delayed = deferred<OperationResult<DeliveryResult>>();
    let key = "";
    let acknowledgements = 0;
    const acceptedWork = crypto.randomUUID();
    const api = seat({
      accept: async (operation) => {
        key = operation.key;
        return delayed.promise;
      },
      recover: async (operation) => ({
        state: "accepted",
        result: result(operation.key, { work: { kind: "receipt-job", id: acceptedWork } }),
      }),
      acknowledge: async () => {
        acknowledgements++;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.open(offers(), a);
    delayed.resolve({
      state: "accepted",
      result: result(key, { work: { kind: "receipt-job", id: acceptedWork } }),
    });
    await sending;
    expect(acknowledgements).toBe(0);
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
    const retained = await recovery.recoverOutstanding({ kind: "sale", id: saleId }, api);
    expect(retained.map((entry) => entry.operation.key)).toEqual([key]);
  });
  it("H6: an Invoice preparation that returns after close never sends acceptance", async () => {
    const { model } = await form("invoice");
    const prepared = deferred<OperationResult<InvoiceSaveResult>>();
    let prepares = 0;
    let accepts = 0;
    const api: InvoiceChoiceApi = {
      ...seat(),
      prepare: async () => {
        prepares++;
        return prepared.promise;
      },
      accept: async () => {
        accepts++;
        return { state: "prepared" };
      },
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(prepares).toBe(1));
    model.close();
    prepared.resolve({ state: "prepared" });
    await saving;
    expect(accepts).toBe(0);
  });
  it("M1: refused save cannot restore a printer withdrawn during the save", async () => {
    const { model } = await form("invoice");
    const response = deferred<OperationResult<InvoiceSaveResult>>();
    let sent = false;
    const api: InvoiceChoiceApi = {
      ...seat(),
      prepare: async () => {
        sent = true;
        return response.promise;
      },
      accept: async () => ({ state: "prepared" }),
    };
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
      }),
      null,
    );
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(sent).toBe(true));
    model.applyOffers(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: a,
        invoiceRevision: 0,
        printers: [offers().printers[1]!],
      }),
    );
    response.resolve({ state: "refused", code: "printer.unavailable" });
    await saving;
    expect(model.printerId).toBeNull();
    expect(model.canPrint).toBe(false);
  });
  it("M2: context replacement during prepare clears its old saving state and gate", async () => {
    const { model } = await form();
    const prepared = deferred<OperationResult<DeliveryResult>>();
    let sent = false;
    const api = seat({
      prepare: async () => {
        sent = true;
        return prepared.promise;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(sent).toBe(true));
    model.applyOffers(offers({ saleId: b }));
    prepared.resolve({ state: "prepared" });
    await sending;
    await model.recover(seat());
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(false);
  });
  it("M4: Receipt with no chosen printer consumes the eligible profile default", async () => {
    const { model } = await form();
    model.open(
      offers({
        context: { surface: "till", deviceId, profileId },
        chosenPrinterId: null,
        defaultPrinterId: b,
      }),
      null,
    );
    expect(model.printerId).toBe(b);
  });
  it("L3: accepting a device Receipt changes no dashboard printer memory", async () => {
    const { model, recovery } = await form();
    model.open(
      offers({ context: { surface: "till", deviceId, profileId }, chosenPrinterId: a }),
      null,
    );
    await model.recover(seat());
    await model.submit(seat());
    expect(model.state).toBe("accepted");
    expect(await recovery.readPreference("receipt")).toBeNull();
  });
});

it("review L4: save fingerprints use normalized field order even when origin fields arrive reversed", async () => {
  const { model, recovery } = await form("invoice");
  let saveId = "";
  const reversed = {
    recoveryEpoch: origin.recoveryEpoch,
    nodeId: origin.nodeId,
    applianceId: origin.applianceId,
  };
  const api: InvoiceChoiceApi = {
    ...seat(),
    prepare: async (save) => {
      saveId = save.saveId;
      return { state: "prepared" };
    },
    accept: async () => ({ state: "prepared" }),
    recover: async () => ({ state: "prepared" }),
  };
  model.open(
    offers({
      origin: reversed,
      context: { surface: "till", deviceId, profileId },
      chosenPrinterId: a,
      invoiceRevision: 0,
    }),
    null,
  );
  await model.recover(seat());
  await model.saveInvoice(b, api);
  const canonical = `{"origin":{"applianceId":"${origin.applianceId}","nodeId":"${origin.nodeId}","recoveryEpoch":"${origin.recoveryEpoch}"},"applianceId":"${origin.applianceId}","saveId":"${saveId}","deviceId":"${deviceId}","expectedRevision":0,"selection":{"id":"${b}"}}`;
  const expected = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical))),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  const retained = await recovery.recoverOutstanding({ kind: "device", id: deviceId }, api);
  expect(retained[0]?.fingerprint).toBe(expected);
});

describe("A1940: what the printer form shows and sends", () => {
  const till = { surface: "till", deviceId, profileId } as const;
  async function sha256(text: string): Promise<string> {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function saveApi(overrides: Partial<InvoiceChoiceApi> = {}): InvoiceChoiceApi {
    return {
      inventory: async () => [],
      recover: async () => ({ state: "fenced", code: "device.invoice_save_unavailable" }),
      acknowledge: async () => {},
      prepare: async () => ({ state: "prepared" }),
      accept: async (operation) => ({
        state: "accepted",
        result: {
          origin,
          saveId: operation.key,
          deviceId,
          revision: 1,
          chosenId: b,
          resolvedId: b,
        },
      }),
      ...overrides,
    };
  }

  it("a first read that fails before anything loaded shows the failed read", async () => {
    const { model } = await form();
    model.readFailed(model.generation);
    expect(model.state).toBe("read-failed");
    expect(model.savedRefreshUnavailable).toBe(false);
  });
  it("changing the returned intent does not change what the form froze", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(seat());
    model.intent!.saleId = b;
    expect(model.intent?.saleId).toBe(saleId);
  });
  it("Print waits for recovery and for the sale to offer printing", async () => {
    const { model } = await form();
    model.open(offers(), a);
    expect(model.canPrint).toBe(false);
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
    model.open(offers({ actions: { ...offers().actions, print: false } }), a);
    await model.recover(seat());
    expect(model.printerId).toBe(a);
    expect(model.canPrint).toBe(false);
  });
  it("a dashboard Invoice can be printed on any offered printer once recovered", async () => {
    const { model } = await form("invoice");
    model.open(offers(), a);
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
    model.selectPrinter(b);
    expect(model.printerId).toBe(b);
    expect(model.canPrint).toBe(true);
  });
  it("choosing another printer for a Receipt keeps Print available", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    model.selectPrinter(b);
    expect(model.canPrint).toBe(true);
    model.open(offers({ context: till, chosenPrinterId: a }), null);
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
    model.selectPrinter(b);
    expect(model.printerId).toBe(b);
    expect(model.canPrint).toBe(true);
  });
  it("choosing the printer a device Invoice already uses needs no new save", async () => {
    const { model } = await form("invoice");
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    model.selectPrinter(a);
    expect(model.canPrint).toBe(true);
  });
  it("a device Receipt switched to another printer before recovery stays printable", async () => {
    const { model } = await form();
    model.open(offers({ context: till, chosenPrinterId: a }), null);
    model.selectPrinter(b);
    await model.recover(seat());
    expect(model.state).toBe("ready");
    expect(model.canPrint).toBe(true);
  });
  it("starting a new load clears the open sale and its choice", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    const before = model.generation;
    const token = model.beginLoad();
    expect(token).not.toBe(before);
    expect(model.state).toBe("loading");
    expect(model.saleId).toBeNull();
    expect(model.printerId).toBeNull();
    expect(model.canPrint).toBe(false);
  });
  it("a device Receipt whose chosen printer is not offered does not fall back to the default", async () => {
    const { model } = await form();
    model.open(
      offers({ context: till, chosenPrinterId: crypto.randomUUID(), defaultPrinterId: b }),
      null,
    );
    expect(model.printerId).toBeNull();
  });
  it("a refresh with nothing chosen does not report a withdrawn choice", async () => {
    const { model } = await form();
    model.open(offers(), null);
    model.applyOffers(offers());
    expect(model.printerId).toBeNull();
    expect(model.selectionWithdrawn).toBe(false);
  });
  it("choosing again after a withdrawn printer clears the withdrawn notice", async () => {
    const { model } = await form();
    model.open(offers(), a);
    model.applyOffers(offers({ printers: [offers().printers[1]!] }));
    expect(model.selectionWithdrawn).toBe(true);
    model.selectPrinter(b);
    expect(model.selectionWithdrawn).toBe(false);
  });
  it("a refresh or failed read while printing keeps the printing state", async () => {
    const { model } = await form();
    const prepared = deferred<OperationResult<DeliveryResult>>();
    let sent = false;
    const api = seat({
      prepare: async () => {
        sent = true;
        return prepared.promise;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    expect(model.state).toBe("saving");
    expect(model.canPrint).toBe(false);
    await vi.waitFor(() => expect(sent).toBe(true));
    model.applyOffers(offers());
    expect(model.state).toBe("saving");
    model.readFailed(model.generation);
    expect(model.state).toBe("saving");
    prepared.resolve({ state: "prepared" });
    await sending;
    expect(model.state).toBe("accepted");
  });
  it("a refresh or failed read after printing keeps the printed and status-unavailable states", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(seat());
    model.applyOffers(offers());
    expect(model.state).toBe("accepted");
    model.readFailed(model.generation);
    expect(model.state).toBe("accepted");
    model.statusUnavailable();
    model.applyOffers(offers());
    expect(model.state).toBe("status-unavailable");
    model.readFailed(model.generation);
    expect(model.state).toBe("status-unavailable");
  });
  it("a new sale arriving after a print shows that sale's printers, or none", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(seat());
    model.applyOffers(offers({ saleId: b }));
    expect(model.state).toBe("ready");
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(seat());
    model.applyOffers(offers({ saleId: b, printers: [] }));
    expect(model.state).toBe("empty");
  });
  it("a saved Invoice choice does not carry to the next sale's failed read", async () => {
    const { model } = await form("invoice");
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    await model.saveInvoice(b, saveApi());
    expect(model.printerId).toBe(b);
    model.applyOffers(offers({ saleId: b, context: till, chosenPrinterId: a, invoiceRevision: 1 }));
    model.readFailed(model.generation);
    expect(model.state).toBe("read-failed");
    expect(model.savedRefreshUnavailable).toBe(false);
  });
  it("a Receipt or dashboard Invoice is printable again after its context changes and recovers", async () => {
    for (const [document, context] of [
      ["receipt", till],
      ["invoice", { surface: "dashboard", deviceId: null, profileId: null }],
    ] as const) {
      const { model } = await form(document);
      model.open(offers({ context, chosenPrinterId: a }), a);
      await model.recover(seat());
      model.applyOffers(offers({ saleId: b, context, chosenPrinterId: a }));
      await model.recover(seat());
      model.selectPrinter(a);
      expect(model.state).toBe("ready");
      expect(model.canPrint).toBe(true);
      model.close();
    }
  });
  it("another till's unanswered Invoice save shows the device Invoice as unknown", async () => {
    const { model } = await form("invoice");
    const other = await DocumentDeliveryRecovery.open(origin.applianceId);
    stores.push(other);
    await other.qualifyOrigin(origin);
    await other.retainOperation({
      kind: "invoice-save",
      operation: { origin, key: crypto.randomUUID() },
      subjectId: deviceId,
      fingerprint: "a".repeat(64),
    });
    const api = seat({ recover: async () => ({ state: "prepared" }) });
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(api);
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
    model.applyOffers(offers({ saleId: b, context: till, chosenPrinterId: a, invoiceRevision: 0 }));
    expect(model.state).toBe("ready");
    await model.recover(api);
    expect(model.state).toBe("unknown");
  });
  it("another tab's unanswered print of this sale shows the sale as unknown", async () => {
    const { model } = await form();
    const other = await DocumentDeliveryRecovery.open(origin.applianceId);
    stores.push(other);
    await other.qualifyOrigin(origin);
    await other.retainOperation({
      kind: "delivery",
      operation: { origin, key: crypto.randomUUID() },
      subjectId: saleId,
      fingerprint: "a".repeat(64),
    });
    model.open(offers(), a);
    expect(model.state).toBe("ready");
    await model.recover(seat({ recover: async () => ({ state: "prepared" }) }));
    expect(model.state).toBe("unknown");
    expect(model.canPrint).toBe(false);
  });
  it("recovering again after a dashboard Invoice printed keeps it printed", async () => {
    const { model } = await form("invoice");
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(seat());
    expect(model.state).toBe("accepted");
    await model.recover(seat());
    expect(model.state).toBe("accepted");
  });
  it("prints recovered as accepted are acknowledged, and none after the form closes", async () => {
    const { model } = await form();
    const first = { origin, key: crypto.randomUUID() };
    const second = { origin, key: crypto.randomUUID() };
    const entry = (operation: typeof first) => ({
      operation,
      subjectId: saleId,
      fingerprint: "a".repeat(64),
      outcome: { state: "accepted" as const, result: result(operation.key) },
    });
    const acknowledged: unknown[] = [];
    model.open(offers(), a);
    await model.recover(
      seat({
        inventory: async () => [entry(first)],
        acknowledge: async (...args) => {
          acknowledged.push(args);
        },
      }),
    );
    expect(acknowledged).toEqual([[first, { kind: "sale", id: saleId }]]);
    expect(model.state).toBe("accepted");

    const held = deferred<void>();
    acknowledged.length = 0;
    const third = { origin, key: crypto.randomUUID() };
    model.open(offers(), a);
    const recovering = model.recover(
      seat({
        inventory: async () => [entry(second), entry(third)],
        acknowledge: async (...args) => {
          acknowledged.push(args);
          await held.promise;
        },
      }),
    );
    await vi.waitFor(() => expect(acknowledged).toHaveLength(1));
    model.open(offers({ saleId: b }), null);
    held.resolve();
    await recovering;
    expect(acknowledged).toEqual([[second, { kind: "sale", id: saleId }]]);
    expect(model.saleId).toBe(b);
    expect(model.state).toBe("ready");
  });
  it("a recovery that finishes after another device Invoice opened leaves the new one ready", async () => {
    const { model } = await form("invoice");
    const inventory = deferred<[]>();
    const api = seat({ inventory: async () => inventory.promise });
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    const recovering = model.recover(api);
    model.open(offers({ saleId: b, context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    inventory.resolve([]);
    await recovering;
    expect(model.saleId).toBe(b);
    expect(model.state).toBe("ready");
  });
  it("a print whose answer was lost is matched by the box's record of it on the chosen printer kind", async () => {
    const { model } = await form();
    let operation = { origin, key: "" };
    model.open(offers(), a);
    await model.recover(seat());
    model.selectPrinter(b);
    await model.submit(
      seat({
        accept: async (sent) => {
          operation = sent;
          throw new Error("lost response");
        },
      }),
    );
    expect(model.state).toBe("unknown");
    const fingerprint = await sha256(canonicalDeliveryIntent(model.intent!, { printerKind: "a4" }));
    await model.recover(
      seat({
        inventory: async () => [
          {
            operation,
            subjectId: saleId,
            fingerprint,
            rememberPreference: true,
            outcome: { state: "accepted", result: result(operation.key, { printerId: b }) },
          },
        ],
      }),
    );
    expect(model.state).toBe("accepted");
  });
  it("a dashboard print on an enrolled device does not become the dashboard's remembered printer", async () => {
    const { model, recovery } = await form();
    model.open(
      offers({ context: { surface: "dashboard", deviceId, profileId: null }, chosenPrinterId: a }),
      null,
    );
    await model.recover(seat());
    await model.submit(seat());
    expect(model.state).toBe("accepted");
    expect(await recovery.readPreference("receipt")).toBeNull();
  });
  it("a print accepted after the form moved to another sale is still remembered", async () => {
    const { model, recovery } = await form();
    const prepared = deferred<OperationResult<DeliveryResult>>();
    let key = "";
    const api = seat({
      prepare: async (operation) => {
        key = operation.key;
        return prepared.promise;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.open(offers({ saleId: b }), null);
    prepared.resolve({ state: "accepted", result: result(key) });
    await sending;
    expect(model.state).toBe("ready");
    expect(await recovery.readPreference("receipt")).toBe(a);
  });
  it("a print failure that arrives after the form moved on leaves the new sale ready", async () => {
    const { model } = await form();
    const accepted = deferred<OperationResult<DeliveryResult>>();
    let sent = false;
    const api = seat({
      accept: async () => {
        sent = true;
        return accepted.promise.then(() => {
          throw new Error("lost response");
        });
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(sent).toBe(true));
    model.open(offers({ saleId: b }), null);
    accepted.resolve({ state: "prepared" });
    await sending;
    expect(model.saleId).toBe(b);
    expect(model.state).toBe("ready");
  });
  it("a refused print after every printer was withdrawn shows no printers and the refusal", async () => {
    const { model } = await form();
    const prepared = deferred<OperationResult<DeliveryResult>>();
    let sent = false;
    const api = seat({
      prepare: async () => {
        sent = true;
        return prepared.promise;
      },
    });
    model.open(offers(), a);
    await model.recover(api);
    const sending = model.submit(api);
    await vi.waitFor(() => expect(sent).toBe(true));
    model.applyOffers(offers({ printers: [] }));
    prepared.resolve({ state: "refused", code: "printer.unavailable" });
    await sending;
    expect(model.state).toBe("empty");
    expect(model.refusal).toBe("printer.unavailable");
  });
  it("a refused print keeps the printers on offer and shows the refusal", async () => {
    const { model } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    await model.submit(
      seat({ prepare: async () => ({ state: "refused", code: "printer.unavailable" }) }),
    );
    expect(model.state).toBe("ready");
    expect(model.refusal).toBe("printer.unavailable");
  });
  it("an unknown Invoice save fenced after every printer was withdrawn shows no printers", async () => {
    const { model } = await form("invoice");
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    await model.saveInvoice(
      b,
      saveApi({
        accept: async () => {
          throw new Error("lost response");
        },
      }),
    );
    expect(model.state).toBe("unknown");
    model.applyOffers(
      offers({ context: till, chosenPrinterId: a, invoiceRevision: 0, printers: [] }),
    );
    expect(model.state).toBe("unknown");
    await model.recoverInvoice(saveApi());
    expect(model.printerId).toBeNull();
    expect(model.state).toBe("empty");
  });
  it("a confirmed Invoice save shows the box's resolved printer and allows Print", async () => {
    const { model } = await form("invoice");
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    const prepared = deferred<OperationResult<InvoiceSaveResult>>();
    let sent = false;
    const saving = model.saveInvoice(
      b,
      saveApi({
        prepare: async () => {
          sent = true;
          return prepared.promise;
        },
      }),
    );
    expect(model.state).toBe("saving");
    await vi.waitFor(() => expect(sent).toBe(true));
    prepared.resolve({ state: "prepared" });
    await saving;
    expect(model.state).toBe("ready");
    expect(model.printerId).toBe(b);
    expect(model.canPrint).toBe(true);
  });
  it("an Invoice save that resolves to a printer not offered here leaves nothing chosen", async () => {
    const { model } = await form("invoice");
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    const elsewhere = crypto.randomUUID();
    await model.saveInvoice(
      b,
      saveApi({
        accept: async (operation) => ({
          state: "accepted",
          result: {
            origin,
            saveId: operation.key,
            deviceId,
            revision: 1,
            chosenId: b,
            resolvedId: elsewhere,
          },
        }),
      }),
    );
    expect(model.printerId).toBeNull();
    expect(model.canPrint).toBe(false);
  });
  it("an Invoice save confirmed after every printer was withdrawn shows no printers", async () => {
    const { model } = await form("invoice");
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    const prepared = deferred<OperationResult<InvoiceSaveResult>>();
    let sent = false;
    const saving = model.saveInvoice(
      b,
      saveApi({
        prepare: async () => {
          sent = true;
          return prepared.promise;
        },
      }),
    );
    await vi.waitFor(() => expect(sent).toBe(true));
    model.applyOffers(
      offers({ context: till, chosenPrinterId: a, invoiceRevision: 0, printers: [] }),
    );
    prepared.resolve({ state: "prepared" });
    await saving;
    expect(model.printerId).toBeNull();
    expect(model.state).toBe("empty");
  });
  it("an Invoice save is not sent for a Receipt, without a revision, or while another save runs", async () => {
    let prepares = 0;
    const held = deferred<OperationResult<InvoiceSaveResult>>();
    const api = saveApi({
      prepare: async () => {
        prepares++;
        return held.promise;
      },
    });
    const receipt = await form();
    receipt.model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await receipt.model.recover(seat());
    await expect(receipt.model.saveInvoice(b, api)).rejects.toThrow("unavailable");
    expect(receipt.model.printerId).toBe(a);
    expect(receipt.model.state).toBe("ready");

    const { model } = await form("invoice");
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: null }), null);
    await model.recover(seat());
    await expect(model.saveInvoice(b, api)).rejects.toThrow("unavailable");
    expect(model.printerId).toBe(a);
    expect(model.state).toBe("ready");
    expect(prepares).toBe(0);

    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(prepares).toBe(1));
    await expect(model.saveInvoice(a, api)).rejects.toThrow("unavailable");
    expect(prepares).toBe(1);
    held.resolve({ state: "prepared" });
    await saving;
  });
  it("an Invoice save whose answer was lost is matched by the box's record of that save", async () => {
    const { model } = await form("invoice");
    let sentSave: unknown = null;
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    await model.saveInvoice(
      b,
      saveApi({
        prepare: async (save) => {
          sentSave = save;
          return { state: "prepared" };
        },
        accept: async () => {
          throw new Error("lost response");
        },
      }),
    );
    expect(model.state).toBe("unknown");
    const save = parseInvoiceSave(sentSave);
    await model.recoverInvoice(
      saveApi({
        inventory: async () => [
          {
            operation: { origin, key: save.saveId },
            subjectId: deviceId,
            fingerprint: await sha256(JSON.stringify(save)),
            outcome: {
              state: "accepted",
              result: {
                origin,
                saveId: save.saveId,
                deviceId,
                revision: 1,
                chosenId: b,
                resolvedId: b,
              },
            },
          },
        ],
      }),
    );
    expect(model.state).toBe("ready");
    expect(model.printerId).toBe(b);
  });
  it("an Invoice save answered after another device Invoice opened changes nothing there", async () => {
    const { model } = await form("invoice");
    const accepted = deferred<OperationResult<InvoiceSaveResult>>();
    let key = "";
    let acknowledgements = 0;
    const api = saveApi({
      prepare: async (save) => {
        key = save.saveId;
        return { state: "prepared" };
      },
      accept: async () => accepted.promise,
      acknowledge: async () => {
        acknowledgements++;
      },
    });
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(key).not.toBe(""));
    model.open(offers({ saleId: b, context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    accepted.resolve({
      state: "accepted",
      result: { origin, saveId: key, deviceId, revision: 1, chosenId: b, resolvedId: b },
    });
    await saving;
    expect(model.printerId).toBe(a);
    expect(model.state).toBe("ready");
    expect(acknowledgements).toBe(0);
  });
  it("an Invoice save failure that arrives after another device Invoice opened leaves it ready", async () => {
    const { model } = await form("invoice");
    const accepted = deferred<void>();
    let sent = false;
    const api = saveApi({
      accept: async () => {
        sent = true;
        await accepted.promise;
        throw new Error("lost response");
      },
    });
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    const saving = model.saveInvoice(b, api);
    await vi.waitFor(() => expect(sent).toBe(true));
    model.open(offers({ saleId: b, context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    accepted.resolve();
    await saving;
    expect(model.state).toBe("ready");
    expect(model.printerId).toBe(a);
  });
  it("another till's Invoice save recovered after the form moved on is neither shown nor acknowledged", async () => {
    const { model } = await form("invoice");
    const operation = { origin, key: crypto.randomUUID() };
    const inventory = deferred<void>();
    let acknowledgements = 0;
    const api = saveApi({
      inventory: async () => {
        await inventory.promise;
        return [
          {
            operation,
            subjectId: deviceId,
            fingerprint: "a".repeat(64),
            outcome: {
              state: "accepted",
              result: {
                origin,
                saveId: operation.key,
                deviceId,
                revision: 1,
                chosenId: b,
                resolvedId: b,
              },
            },
          },
        ];
      },
      acknowledge: async () => {
        acknowledgements++;
      },
    });
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    const recovering = model.recoverInvoice(api);
    model.open(offers({ saleId: b, context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    inventory.resolve();
    await recovering;
    expect(model.printerId).toBe(a);
    expect(acknowledgements).toBe(0);
  });
  it("an Invoice recovery that fails shows unknown, unless the choice was already saved or the form moved on", async () => {
    const { model } = await form("invoice");
    const failing = saveApi({
      inventory: async () => {
        throw new Error("offline");
      },
    });
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    expect(model.state).toBe("ready");
    await model.recoverInvoice(failing);
    expect(model.state).toBe("unknown");

    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    await model.recover(seat());
    await model.saveInvoice(b, saveApi());
    expect(model.state).toBe("ready");
    await model.recoverInvoice(failing);
    expect(model.state).toBe("ready");
    expect(model.printerId).toBe(b);

    const failed = deferred<void>();
    let asked = false;
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    const recovering = model.recoverInvoice(
      saveApi({
        inventory: async () => {
          asked = true;
          await failed.promise;
          throw new Error("offline");
        },
      }),
    );
    await vi.waitFor(() => expect(asked).toBe(true));
    model.open(offers({ saleId: b, context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    failed.resolve();
    await recovering;
    expect(model.state).toBe("ready");
  });
  it("a late read for a sale opened before a context change is ignored by the next opening", async () => {
    const { model } = await form();
    const old = model.open(offers(), a);
    model.applyOffers(offers({ saleId: b }));
    model.open(offers({ invoiceNumber: "F/1043" }), a);
    model.applyOffers(offers({ saleId: b, printers: [] }), old);
    model.readFailed(old);
    expect(model.saleId).toBe(saleId);
    expect(model.state).toBe("ready");
  });
  it("a second form on a recovered sale still waits for its own recovery", async () => {
    const { model, recovery } = await form();
    model.open(offers(), a);
    await model.recover(seat());
    expect(model.canPrint).toBe(true);
    const second = new DocumentPrinterForm(recovery, "receipt");
    second.open(offers(), a);
    expect(second.canPrint).toBe(false);
  });
  it("reopening clears the previous sale's notices", async () => {
    const { model } = await form("invoice");
    model.open(offers({ printers: [offers().printers[0]!] }), b);
    expect(model.unavailablePreference).toBe(true);
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    expect(model.unavailablePreference).toBe(false);
    model.applyOffers(
      offers({
        context: till,
        chosenPrinterId: a,
        invoiceRevision: 0,
        printers: [offers().printers[1]!],
      }),
    );
    expect(model.selectionWithdrawn).toBe(true);
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 0 }), null);
    expect(model.selectionWithdrawn).toBe(false);
    await model.recover(seat());
    await model.saveInvoice(b, saveApi());
    model.readFailed(model.generation);
    expect(model.savedRefreshUnavailable).toBe(true);
    model.open(offers({ context: till, chosenPrinterId: a, invoiceRevision: 1 }), null);
    expect(model.savedRefreshUnavailable).toBe(false);
  });
});
