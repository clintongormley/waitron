import type { WaitingUiLocale } from "./waiting-page.js";

const catalan = {
  title: "El servidor està restaurant la còpia de seguretat i espera que se’n confirmi l’hora.",
  unavailable: "No s’ha pogut obrir la comprovació de l’hora.",
  keyLabel: "Clau mestra",
  keyRefused: "La clau mestra és incorrecta.",
  wrongKey: "La clau mestra és incorrecta. La clau esperada és la del {keyName}.",
  keyContinue: "Continua",
  onBox:
    "Aquesta pàgina és oberta al mateix servidor i no pot comprovar-ne l’hora. Obre-la en un telèfon, una tauleta o un altre ordinador.",
  setRefused: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  setReasons: {
    later: "L’hora d’aquest dispositiu és anterior a l’hora triada per a la restauració.",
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
      unavailable: string;
      keyLabel: string;
      /** A wrong key with no name staged for the backup. */
      keyRefused: string;
      /** `{keyName}` stands for the backup's master key's name. */
      wrongKey: string;
      keyContinue: string;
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
    unavailable: "The time check could not open.",
    keyLabel: "Master key",
    keyRefused: "Wrong master key.",
    wrongKey: "Wrong master key. The expected key is dated {keyName}.",
    keyContinue: "Continue",
    onBox: "This screen is on the box itself, so its time does not count.",
    setRefused: "Request unsuccessful, please try again.",
    setReasons: {
      later: "This device's time is earlier than the time chosen for this restore.",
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
  "eu-ES": {
    title:
      "Waitron zerbitzaria segurtasun-kopia leheneratzen ari da eta ordua berresteko zain dago.",
    unavailable: "Ezin izan da ordua egiaztatzeko pantaila ireki.",
    keyLabel: "Gako nagusia",
    keyRefused: "Gako nagusia okerra da.",
    wrongKey: "Gako nagusia okerra da. Espero den gakoaren data: {keyName}.",
    keyContinue: "Jarraitu",
    onBox: "Pantaila hau Waitron zerbitzarian bertan dago. Beraz, haren orduak ez du balio.",
    setRefused: "Eragiketak huts egin du, saiatu berriro.",
    setReasons: {
      later: "Gailu honen ordua leheneratze honetarako hautatutako ordua baino lehenagokoa da.",
      refused: "Waitron zerbitzariak ezin izan du erlojua gailu honen orduarekin doitu.",
      challenge: "Waitron zerbitzariak ezin izan du bere ordua gailu honenarekin alderatu.",
      differs: "Waitron zerbitzariaren eta gailu honen orduak ez datoz bat.",
      stale: "Waitron zerbitzariaren erlojuaren irakurketa zaharkituta dago.",
      target_invalid: "Gailu honen data Waitron zerbitzariak onartzen duen tartetik kanpo dago.",
      host_unavailable: "Waitron zerbitzariaren erloju-zerbitzua ez dago erabilgarri.",
      synchronised: "Waitron zerbitzariak Internet bidez sinkronizatzen du dagoeneko ordua.",
      agrees: "Waitron zerbitzariaren ordua bat dator jada gailu honenarekin.",
      pending_step: "Waitron zerbitzariak ez du amaitu aurreko ordu-aldaketa gordetzen.",
      unverified:
        "Waitron zerbitzariak erlojua doitu du, baina ezin izan du ordu berria egiaztatu.",
    },
  },
  "gl-ES": {
    title: "O servidor está a restaurar a copia de seguridade e agarda a confirmación da hora.",
    unavailable: "Non se puido abrir a comprobación da hora.",
    keyLabel: "Chave mestra",
    keyRefused: "A chave mestra é incorrecta.",
    wrongKey: "A chave mestra é incorrecta. A chave esperada é a do {keyName}.",
    keyContinue: "Continúa",
    onBox: "Esta pantalla está no propio servidor, polo que a súa hora non conta.",
    setRefused: "Non se puido completar a solicitude. Téntao de novo.",
    setReasons: {
      later: "A hora deste dispositivo é anterior á escollida para esta restauración.",
      refused: "O servidor non puido axustar o reloxo coa hora deste dispositivo.",
      challenge: "O servidor non puido comparar a súa hora coa deste dispositivo.",
      differs: "A hora do servidor e a deste dispositivo non coinciden.",
      stale: "A lectura do reloxo do servidor xa non está actualizada.",
      target_invalid: "A data deste dispositivo está fóra do intervalo que admite o servidor.",
      host_unavailable: "O servizo de reloxo do servidor non está dispoñible.",
      synchronised: "O servidor xa sincroniza a hora por internet.",
      agrees: "A hora do servidor xa coincide coa deste dispositivo.",
      pending_step: "O servidor aínda non rematou de gardar o cambio de hora anterior.",
      unverified: "O servidor axustou o reloxo pero non puido verificar a nova hora.",
    },
  },
  "es-ES": {
    title: "El servidor está restaurando tu copia y espera a confirmar su hora.",
    unavailable: "No se pudo abrir la comprobación de la hora.",
    keyLabel: "Clave maestra",
    keyRefused: "Clave maestra incorrecta.",
    wrongKey: "Clave maestra incorrecta. La clave esperada es la del {keyName}.",
    keyContinue: "Continuar",
    onBox: "Esta pantalla está en el propio servidor, así que su hora no cuenta.",
    setRefused: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    setReasons: {
      later: "La hora de este dispositivo es anterior a la hora elegida para esta restauración.",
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
    onBox:
      "Esta pàgina és oberta al mateix servidor i no pot comprovar-ne l’hora. Obri-la en un telèfon, una tauleta o un altre ordinador.",
    setReasons: {
      ...catalan.setReasons,
      later: "L’hora d’este dispositiu és anterior a l’hora triada per a la restauració.",
      refused: "El servidor no ha pogut ajustar el rellotge amb l’hora d’este dispositiu.",
      challenge: "El servidor no ha pogut comparar la seua hora amb la d’este dispositiu.",
      differs: "L’hora del servidor i la d’este dispositiu no coincidixen.",
      target_invalid: "La data d’este dispositiu està fora de l’interval que admet el servidor.",
      agrees: "L’hora del servidor ja coincidix amb la d’este dispositiu.",
      pending_step: "El servidor encara no ha acabat de guardar el canvi d’hora anterior.",
    },
  },
};
