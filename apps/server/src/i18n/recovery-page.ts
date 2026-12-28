import type { WaitingUiLocale } from "./waiting-page.js";
import type { ErrorCode } from "@waitron/shared";

type OperatorWords = Readonly<
  Record<
    WaitingUiLocale,
    {
      /** What is wrong, in the operator's terms. */
      title: string;
      action: string;
    }
  >
>;

export { RECOVERY_PAGE_WORDS, FREE_SPACE } from "./recovery-page-details.js";

/**
 * Recorded before the server starts, so a boot that hangs still leaves the page something true to
 * say. Not an `AppError` code: nothing throws it.
 *
 * It lives here, not in `node-entry.ts` which writes it: exported from there it closes an import
 * cycle, and in the esbuild bundle the computed key in `../start-failure-cause.ts` then evaluates
 * to `undefined`.
 */
export const BOOT_INCOMPLETE = "server.boot_incomplete";

/** Like `BOOT_INCOMPLETE`: nothing throws it, and it lives here for the same reason. */
export const HOLDER_STALLED = "provisioning.database_holder_stalled";

function regional(
  euTitle: string,
  euAction: string,
  glTitle: string,
  glAction: string,
  title: string,
  action: string,
) {
  const ca = { title, action };
  return {
    "eu-ES": { title: euTitle, action: euAction },
    "gl-ES": { title: glTitle, action: glAction },
    "ca-ES": ca,
    "ca-ES-valencia": ca,
  };
}

export const OPERATOR_WORDS: Readonly<Partial<Record<ErrorCode, OperatorWords>>> = {
  "setup.start_again_kept": {
    ...regional(
      "«Hasi berriro» ez da amaitu eta Waitron zerbitzari honetan dagoen guztia gorde da.",
      "Ez da ezer mugitu. Orri honek hemen jarraituko du Waitron zerbitzari honetan Waitron berriz instalatu arte. Waitron berriz instalatuz gero, zerbitzariko guztia galduko da, gordetako fitxategiak barne.",
      "«Comeza de novo» non rematou e conservouse todo o contido do servidor.",
      "Non se moveu nada. Esta páxina seguirá aquí ata que se reinstale Waitron neste servidor. Ao reinstalar Waitron pérdese todo o contido do servidor, incluídos os ficheiros conservados.",
      "«Torna a començar» no ha acabat i s’ha conservat tot el contingut del servidor.",
      "No s’ha mogut res. La pàgina es manté fins a la reinstal·lació de Waitron al servidor. Si es torna a instal·lar, es perd tot el contingut del servidor, inclosos els fitxers conservats.",
    ),
    "en-GB": {
      title: "Start again did not finish, and everything on this box was kept.",
      action:
        "Nothing was moved. This page stays until Waitron is reinstalled on this box. If Waitron is reinstalled, everything on this box is lost, the kept files included.",
    },
    "es-ES": {
      title: "«Empezar de nuevo» no terminó y se ha conservado todo lo que hay en este servidor.",
      action:
        "No se ha movido nada. Esta página sigue hasta que se reinstale Waitron en este servidor. Si se reinstala Waitron, se pierde todo lo que hay en el servidor, también los archivos conservados.",
    },
  },
};
