import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./role-screen.js";
import type { SetupRoleScreen } from "./role-screen.js";

type Emitted = { kind: "goto"; detail: unknown };

function collect(host: HTMLElement): Emitted[] {
  const events: Emitted[] = [];
  host.addEventListener("setup-goto", (e) =>
    events.push({ kind: "goto", detail: (e as CustomEvent).detail }),
  );
  return events;
}

const q = (el: SetupRoleScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

describe("setup-role-screen", () => {
  it("offers the continuous copy first, then a backup file, then a mirror", async () => {
    const { el } = await mountWidget<SetupRoleScreen>("setup-role-screen", {});
    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-choice-row")].map(
        (row) => row.dataset.test,
      ),
    ).toEqual(["choose-restore-bucket", "choose-restore", "choose-mirror"]);
  });

  it.each([
    [
      "en-GB",
      "A mirror can take over only after it has joined a running primary.",
      "This box joins the primary and keeps a copy of the restaurant's data. Once it has joined, it can take over: by a handover from the primary's Servers page, or by an emergency switch if the primary fails. A new box cannot join a primary that is already gone: to recover then, choose Restore from backup or Restore from my backup location.",
    ],
    [
      "es-ES",
      "Una réplica solo puede sustituir al principal después de unirse a un principal en marcha.",
      "Este servidor se une al principal y guarda una copia de los datos del restaurante. Cuando termina de unirse, puede sustituirlo: con un traspaso desde la página Servidores del principal, o con un cambio de emergencia si el principal falla. Un servidor nuevo no puede unirse a un principal que ya no está: para recuperar el restaurante en ese caso, elige Restaurar desde una copia de seguridad o Restaurar desde mi ubicación de la copia de seguridad.",
    ],
  ] as const)(
    "says a mirror keeps a copy and can take over once it has joined (%s)",
    async (locale, intro, copy) => {
      setLocale(locale);
      const { el } = await mountWidget<SetupRoleScreen>("setup-role-screen", {});
      const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
      expect(text(q(el, ".intro")!).endsWith(` ${intro}`)).toBe(true);
      expect(text(q(el, "[data-test=choose-mirror]")!)).toBe(copy);
    },
  );

  it("navigates to restore-bucket on the bucket choice", async () => {
    const { el, host } = await mountWidget<SetupRoleScreen>("setup-role-screen", {});
    const events = collect(host);
    q(el, "[data-test=choose-restore-bucket]")!.click();
    expect(events).toEqual([{ kind: "goto", detail: { screen: "restore-bucket" } }]);
  });

  it("navigates to connect on the mirror choice", async () => {
    const { el, host } = await mountWidget<SetupRoleScreen>("setup-role-screen", {});
    const events = collect(host);
    q(el, "[data-test=choose-mirror]")!.click();
    expect(events).toEqual([{ kind: "goto", detail: { screen: "connect" } }]);
  });

  it("navigates to restore on the backup choice", async () => {
    const { el, host } = await mountWidget<SetupRoleScreen>("setup-role-screen", {});
    const events = collect(host);
    q(el, "[data-test=choose-restore]")!.click();
    expect(events).toEqual([{ kind: "goto", detail: { screen: "restore" } }]);
  });

  it("steps back to the mode screen", async () => {
    const { el, host } = await mountWidget<SetupRoleScreen>("setup-role-screen", {});
    const events = collect(host);
    q(el, "[data-test=back]")!.click();
    expect(events).toEqual([{ kind: "goto", detail: { screen: "mode" } }]);
  });
});

describe("setup-role-screen in Spanish", () => {
  const text = (node: Element): string => node.textContent!.replace(/\s+/g, " ").trim();
  /** The heading the choice row draws in its own shadow root, and the copy slotted into it. */
  const row = (el: SetupRoleScreen, id: string): { heading: string; copy: string } => {
    const choice = q(el, `[data-test=${id}]`)!;
    expect(choice.localName).toBe("wt-choice-row");
    return {
      heading: text(choice.shadowRoot!.querySelector("[part=heading]")!),
      copy: text(choice),
    };
  };

  it("names every choice in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupRoleScreen>("setup-role-screen", {});
    expect(text(q(el, "h1")!)).toBe("Unirse a un restaurante existente o recuperarlo");
    expect(row(el, "choose-mirror")).toEqual({
      heading: "Añadir un nodo réplica",
      copy: "Este servidor se une al principal y guarda una copia de los datos del restaurante. Cuando termina de unirse, puede sustituirlo: con un traspaso desde la página Servidores del principal, o con un cambio de emergencia si el principal falla. Un servidor nuevo no puede unirse a un principal que ya no está: para recuperar el restaurante en ese caso, elige Restaurar desde una copia de seguridad o Restaurar desde mi ubicación de la copia de seguridad.",
    });
    expect(row(el, "choose-restore")).toEqual({
      heading: "Restaurar desde una copia de seguridad",
      copy: "Recupera el restaurante en este servidor nuevo desde una copia de seguridad cifrada de Waitron cuando no haya ningún otro servidor funcionando con datos más recientes del restaurante.",
    });
    expect(row(el, "choose-restore-bucket")).toEqual({
      heading: "Restaurar desde mi ubicación de la copia de seguridad",
      copy: "Reconstruye el restaurante en este servidor nuevo a partir de la copia continua de tu propio almacenamiento, cuando el servidor anterior ya no esté. Necesitas sus datos, las claves de acceso y la clave maestra.",
    });
    expect(text(q(el, "[data-test=back]")!)).toBe("Volver");
  });

  it("switches language while mounted", async () => {
    const { el } = await mountWidget<SetupRoleScreen>("setup-role-screen", {});
    expect(text(q(el, "h1")!)).toBe("Join or recover an existing restaurant");
    setLocale("es-ES");
    await el.updateComplete;
    expect(text(q(el, "h1")!)).toBe("Unirse a un restaurante existente o recuperarlo");
    expect(text(q(el, "[data-test=back]")!)).toBe("Volver");
  });
});
