import type { WaitingUiLocale } from "./waiting-page.js";

const catalan = {
  title: "El servidor està restaurant la còpia de seguretat i espera que se’n confirmi l’hora.",
  why: "Per evitar que es repeteixi cap sèrie de facturació, el servidor només crea les noves sèries quan té l’hora confirmada. Continua sol quan pot comprovar l’hora per internet o quan la confirmes a la pàgina on has iniciat la restauració. Si has tancat aquella pàgina, escriu la clau mestra a sota per confirmar l’hora des d’aquest dispositiu.",
  keyLabel: "Clau mestra",
  keyRefused: "La clau mestra és incorrecta.",
  wrongKey: "La clau mestra és incorrecta. La clau esperada és la del {keyName}.",
  keyContinue: "Continua",
  waitingForClock:
    "Abans de crear les noves sèries de facturació, el servidor necessita que tornis a confirmar l’hora. Comprova que totes dues hores siguin correctes i prem Confirma l’hora. Si l’hora del servidor és incorrecta, prem Aquest dispositiu per ajustar-la amb l’hora d’aquest dispositiu.",
  deviceClockWrong: "Si l’hora d’aquest dispositiu és incorrecta, corregeix-la primer.",
  deviceTime: "Hora d’aquest dispositiu:",
  serverTime: "Hora del servidor:",
  confirm: "Confirma l’hora",
  thisDevice: "Aquest dispositiu",
  confirmed: "Hora confirmada. El servidor continua la restauració automàticament.",
  onBox: "Aquesta pantalla és al mateix servidor i la seva hora no compta.",
  setRefused: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  setReasons: {
    later:
      "L’hora d’aquest dispositiu és anterior a l’hora que la restauració ha triat per a la nova sèrie de facturació.",
    refused: "El servidor no ha pogut ajustar el rellotge amb l’hora d’aquest dispositiu.",
    challenge: "El servidor no ha pogut comparar la seva hora amb la d’aquest dispositiu.",
    differs: "L’hora del servidor i la d’aquest dispositiu no coincideixen.",
    stale: "La lectura del rellotge del servidor ja no és actual.",
    target_invalid: "La data d’aquest dispositiu és fora de l’interval que admet el servidor.",
    host_unavailable: "El servei de rellotge del servidor no està disponible.",
    synchronised: "El servidor ja manté l’hora per internet.",
    agrees: "L’hora del servidor ja coincideix amb la d’aquest dispositiu.",
    pending_step: "El servidor encara no ha acabat de desar el canvi d’hora anterior.",
    unverified: "El servidor ha ajustat el rellotge, però no ha pogut verificar la nova hora.",
  },
};

/** The key field's wording follows the recovery pack's MASTER_KEY_FIELD_WORDS. */
export const START_CLOCK_WAITING_WORDS: Readonly<
  Record<
    WaitingUiLocale,
    {
      title: string;
      why: string;
      keyLabel: string;
      /** A wrong key with no name staged for the backup. */
      keyRefused: string;
      /** `{keyName}` stands for the backup's master key's name. */
      wrongKey: string;
      keyContinue: string;
      waitingForClock: string;
      deviceClockWrong: string;
      deviceTime: string;
      serverTime: string;
      confirm: string;
      thisDevice: string;
      confirmed: string;
      onBox: string;
      setRefused: string;
      setReasons: Readonly<
        Record<
          | "later"
          | "refused"
          | "challenge"
          | "differs"
          | "stale"
          | "target_invalid"
          | "host_unavailable"
          | "synchronised"
          | "agrees"
          | "pending_step"
          | "unverified",
          string
        >
      >;
    }
  >
> = {
  "en-GB": {
    title: "The box is restoring your backup and is waiting to confirm its time.",
    why: "So that no invoice series is ever repeated, it creates its new series only once its time is confirmed. It carries on by itself once it can check its time over the internet, or once its time is confirmed on the page where the restore was started. If that page is closed, type the master key below to confirm the time from this device.",
    keyLabel: "Master key",
    keyRefused: "Wrong master key.",
    wrongKey: "Wrong master key. The expected key is dated {keyName}.",
    keyContinue: "Continue",
    waitingForClock:
      "Before it creates the new invoice series, the box needs you to confirm its time again. Check that both times below are right, then press Confirm the time. If the box's time is wrong, press This device to set it from this device's time.",
    deviceClockWrong: "If this device's time is wrong, correct it first.",
    deviceTime: "This device's time:",
    serverTime: "The box's time:",
    confirm: "Confirm the time",
    thisDevice: "This device",
    confirmed: "Time confirmed. The box carries on with the restore by itself.",
    onBox: "This screen is on the box itself, so its time does not count.",
    setRefused: "Request unsuccessful, please try again.",
    setReasons: {
      later:
        "This device's time is earlier than the time this restore chose for the new invoice series.",
      refused: "The box could not set its clock from this device.",
      challenge: "The box could not compare its time with this device's time.",
      differs: "The box's time and this device's time do not match.",
      stale: "The box's clock reading is no longer current.",
      target_invalid: "This device's date is outside the range the box accepts.",
      host_unavailable: "The box's clock service is unavailable.",
      synchronised: "The box is already keeping time over the internet.",
      agrees: "The box's time already agrees with this device's time.",
      pending_step: "The box has not finished saving its previous clock change.",
      unverified: "The box changed its clock but could not verify the new time.",
    },
  },
  "es-ES": {
    title: "El servidor está restaurando tu copia y espera a confirmar su hora.",
    why: "Para que ninguna serie de facturas se repita, solo crea sus series nuevas cuando su hora está confirmada. Sigue solo en cuanto pueda comprobar su hora por internet, o cuando se confirme su hora en la página donde se empezó la restauración. Si esa página está cerrada, escribe abajo la clave maestra para confirmar la hora desde este dispositivo.",
    keyLabel: "Clave maestra",
    keyRefused: "Clave maestra incorrecta.",
    wrongKey: "Clave maestra incorrecta. La clave esperada es la del {keyName}.",
    keyContinue: "Continuar",
    waitingForClock:
      "Antes de crear las series de facturas nuevas, el servidor necesita que vuelvas a confirmar su hora. Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora. Si la hora del servidor está mal, pulsa Este dispositivo para ponerla con la hora de este dispositivo.",
    deviceClockWrong: "Si la hora de este dispositivo está mal, corrígela primero.",
    deviceTime: "Hora de este dispositivo:",
    serverTime: "Hora del servidor:",
    confirm: "Confirmar la hora",
    thisDevice: "Este dispositivo",
    confirmed: "Hora confirmada. El servidor sigue solo con la restauración.",
    onBox: "Esta pantalla está en el propio servidor, así que su hora no cuenta.",
    setRefused: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    setReasons: {
      later:
        "La hora de este dispositivo es anterior a la hora que eligió esta restauración para la nueva serie de facturas.",
      refused: "El servidor no ha podido ponerse en hora con este dispositivo.",
      challenge: "El servidor no ha podido comparar su hora con la de este dispositivo.",
      differs: "La hora del servidor y la de este dispositivo no coinciden.",
      stale: "La lectura del reloj del servidor ya no está actualizada.",
      target_invalid:
        "La fecha de este dispositivo está fuera del intervalo que admite el servidor.",
      host_unavailable: "El servicio de reloj del servidor no está disponible.",
      synchronised: "El servidor ya mantiene la hora por internet.",
      agrees: "La hora del servidor ya coincide con la de este dispositivo.",
      pending_step: "El servidor aún no ha terminado de guardar el cambio de hora anterior.",
      unverified: "El servidor cambió la hora de su reloj, pero no pudo verificar la nueva hora.",
    },
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    title: "El servidor està restaurant la còpia de seguretat i espera que se’n confirme l’hora.",
    why: "Per a evitar que es repetisca cap sèrie de facturació, el servidor només crea les noves sèries quan té l’hora confirmada. Continua sol quan pot comprovar l’hora per internet o quan la confirmes en la pàgina on has iniciat la restauració. Si has tancat aquella pàgina, escriu la clau mestra davall per a confirmar l’hora des d’este dispositiu.",
    waitingForClock:
      "Abans de crear les noves sèries de facturació, el servidor necessita que tornes a confirmar l’hora. Comprova que les dos hores siguen correctes i prem Confirma l’hora. Si l’hora del servidor és incorrecta, prem Este dispositiu per a ajustar-la amb l’hora d’este dispositiu.",
    deviceClockWrong: "Si l’hora d’este dispositiu és incorrecta, corregix-la primer.",
    deviceTime: "Hora d’este dispositiu:",
    thisDevice: "Este dispositiu",
    onBox: "Esta pantalla està en el mateix servidor i la seua hora no compta.",
    setReasons: {
      ...catalan.setReasons,
      later:
        "L’hora d’este dispositiu és anterior a l’hora que la restauració ha triat per a la nova sèrie de facturació.",
      refused: "El servidor no ha pogut ajustar el rellotge amb l’hora d’este dispositiu.",
      challenge: "El servidor no ha pogut comparar la seua hora amb la d’este dispositiu.",
      differs: "L’hora del servidor i la d’este dispositiu no coincidixen.",
      target_invalid: "La data d’este dispositiu està fora de l’interval que admet el servidor.",
      agrees: "L’hora del servidor ja coincidix amb la d’este dispositiu.",
      pending_step: "El servidor encara no ha acabat de guardar el canvi d’hora anterior.",
    },
  },
};
