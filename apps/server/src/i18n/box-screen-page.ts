import { PHONE_NETWORK } from "@waitron/shared/src/i18n/link-labels.js";

export const BOX_SCREEN = {
  "es-ES": {
    invite: "Configura este servidor desde un teléfono o un ordenador",
    how: PHONE_NETWORK.es,
    offline: "Conecta este servidor a la red",
    busy: "Se está configurando este servidor",
  },
  "en-GB": {
    invite: "Set up this box from a phone or computer",
    how: PHONE_NETWORK.en,
    offline: "Connect this box to the network",
    busy: "This box is being set up",
  },
  "ca-ES": {
    invite: "Configura aquest servidor des d’un telèfon o un ordinador",
    how: PHONE_NETWORK["ca-ES"],
    offline: "Connecta aquest servidor a la xarxa",
    busy: "S’està configurant aquest servidor",
  },
  "ca-ES-valencia": {
    invite: "Configura este servidor des d’un telèfon o un ordinador",
    how: PHONE_NETWORK["ca-ES-valencia"],
    offline: "Connecta este servidor a la xarxa",
    busy: "S’està configurant este servidor",
  },
  "gl-ES": {
    invite: "Configura este servidor desde un teléfono ou un ordenador",
    how: PHONE_NETWORK["gl-ES"],
    offline: "Conecta este servidor á rede",
    busy: "Estase configurando este servidor",
  },
  "eu-ES": {
    invite: "Konfiguratu Waitron zerbitzari hau telefono edo ordenagailu batetik",
    how: PHONE_NETWORK["eu-ES"],
    offline: "Konektatu Waitron zerbitzari hau sarera",
    busy: "Waitron zerbitzari hau konfiguratzen",
  },
} as const;
