import type { SupportedLocale } from "@waitron/shared";

/** The words of the page a restore's start shows while it waits to confirm its time. The key
 * field's label and wrong-key line are every master-key field's (`@waitron/recovery-pack`'s
 * `MASTER_KEY_FIELD_WORDS`), copied so this module imports only types; its unnamed wrong-key line
 * repeats setup's `restore.allocation_key_missing`. */
export const START_CLOCK_WAITING_WORDS: Readonly<
  Record<
    SupportedLocale,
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
    keyRefused: "Enter the selected backup’s master key.",
    wrongKey: "Wrong master key. The expected key is dated {keyName}.",
    keyContinue: "Continue",
    waitingForClock:
      "Before it creates the new invoice series, the box needs you to confirm its time again. Check that both times below are right, then press Confirm the time. If the box's time is wrong, press This device to set it from this device's time.",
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
    why: "Para que ninguna serie de facturas se repita, solo crea sus series nuevas cuando su hora está confirmada. Sigue sola en cuanto pueda comprobar su hora por internet, o cuando se confirme su hora en la página donde se empezó la restauración. Si esa página está cerrada, escribe abajo la clave maestra para confirmar la hora desde este dispositivo.",
    keyLabel: "Clave maestra",
    keyRefused: "Introduce la clave maestra de la copia elegida.",
    wrongKey: "Clave maestra incorrecta. La clave esperada es la del {keyName}.",
    keyContinue: "Continuar",
    waitingForClock:
      "Antes de crear las series de facturas nuevas, el servidor necesita que vuelvas a confirmar su hora. Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora. Si la hora del servidor está mal, pulsa Este dispositivo para ponerla con la hora de este dispositivo.",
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
};
