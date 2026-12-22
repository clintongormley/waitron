import { catalanPrefix } from "./catalan-mail.js";
const catalanChanges = {
  password_changed: "Ha canviat la teva contrasenya.",
  passkey_added: "S’ha afegit una clau d’accés al teu compte.",
  passkey_removed: "S’ha eliminat una clau d’accés del teu compte.",
  authenticator_set_up: "S’ha configurat un autenticador per al teu compte.",
  authenticator_removed: "S’ha eliminat l’autenticador del teu compte.",
  recovery_codes_regenerated: "S’han regenerat els teus codis de recuperació.",
  email_changed: "Ha canviat la teva adreça de correu d’accés.",
  google_connected: "S’ha connectat l’accés amb Google al teu compte.",
  google_disconnected: "S’ha desconnectat l’accés amb Google del teu compte.",
};

export const SECURITY_CHANGE_EMAIL_WORDS = {
  en: {
    subject: "Your account security changed",
    managerPin: {
      subject: "Your Waitron PIN was changed",
      text: (editorName: string, venue: string, at: string) =>
        `${editorName} has changed your PIN at ${venue} on ${at}.`,
    },
    changes: {
      password_changed: "Your password was changed.",
      passkey_added: "A passkey was added to your account.",
      passkey_removed: "A passkey was removed from your account.",
      authenticator_set_up: "An authenticator was set up for your account.",
      authenticator_removed: "The authenticator was removed from your account.",
      recovery_codes_regenerated: "Your recovery codes were regenerated.",
      email_changed: "Your sign-in email address was changed.",
      google_connected: "Google sign-in was connected to your account.",
      google_disconnected: "Google sign-in was disconnected from your account.",
    },
    text: (venue: string, change: string, when: string) =>
      `${venue}: ${change} Changed on ${when}.\n\nIf this was not you, sign in, remove any login method you don't recognise and change your password; if you can't sign in, ask a venue administrator to reset your login.`,
  },
  "gl-ES": {
    subject: "Cambiou a seguridade da túa conta",
    managerPin: {
      subject: "Cambiouse o teu PIN de Waitron",
      text: (editorName: string, venue: string, at: string) =>
        `${editorName} cambiou o teu PIN en ${venue} o ${at}.`,
    },
    changes: {
      password_changed: "Cambiouse o teu contrasinal.",
      passkey_added: "Engadiuse unha chave de acceso á túa conta.",
      passkey_removed: "Eliminouse unha chave de acceso da túa conta.",
      authenticator_set_up: "Configurouse un autenticador para a túa conta.",
      authenticator_removed: "Eliminouse o autenticador da túa conta.",
      recovery_codes_regenerated: "Xeráronse de novo os teus códigos de recuperación.",
      email_changed: "Cambiouse o teu correo de acceso.",
      google_connected: "Conectouse o acceso con Google á túa conta.",
      google_disconnected: "Desconectouse o acceso con Google da túa conta.",
    },
    text: (venue: string, change: string, when: string) =>
      `${venue}: ${change} Cambio realizado o ${when}.\n\nSe non fuches ti, accede á túa conta, elimina os métodos de acceso que non recoñezas e cambia o contrasinal. Se non podes acceder, pídelle a un administrador do local que restableza o teu acceso.`,
  },
  es: {
    subject: "Cambió la seguridad de tu cuenta",
    managerPin: {
      subject: "Se cambió tu PIN de Waitron",
      text: (editorName: string, venue: string, at: string) =>
        `${editorName} ha cambiado tu PIN en ${venue} el ${at}.`,
    },
    changes: {
      password_changed: "Se cambió tu contraseña.",
      passkey_added: "Se añadió una llave de acceso a tu cuenta.",
      passkey_removed: "Se eliminó una llave de acceso de tu cuenta.",
      authenticator_set_up: "Se configuró un autenticador para tu cuenta.",
      authenticator_removed: "Se eliminó el autenticador de tu cuenta.",
      recovery_codes_regenerated: "Se regeneraron tus códigos de recuperación.",
      email_changed: "Se cambió tu correo de acceso.",
      google_connected: "Se conectó el acceso con Google a tu cuenta.",
      google_disconnected: "Se desconectó el acceso con Google de tu cuenta.",
    },
    text: (venue: string, change: string, when: string) =>
      `${venue}: ${change} Cambio realizado el ${when}.\n\nSi no has sido tú, entra, elimina cualquier método de acceso que no reconozcas y cambia tu contraseña; si no puedes entrar, pide a un administrador del local que restablezca tu acceso.`,
  },
  "ca-ES": {
    subject: "Ha canviat la seguretat del teu compte",
    managerPin: {
      subject: "Ha canviat el teu PIN de Waitron",
      text: (editorName: string, venue: string, at: string) =>
        `${editorName} ha canviat el teu PIN a ${venue} ${catalanPrefix("el", at)}${at}.`,
    },
    changes: catalanChanges,
    text: (venue: string, change: string, when: string) =>
      `${venue}: ${change} Canvi fet ${catalanPrefix("el", when)}${when}.\n\nSi no has estat tu, accedeix al teu compte, elimina qualsevol mètode d’accés que no reconeguis i canvia la contrasenya. Si no hi pots accedir, demana a un administrador del local que et restableixi l’accés.`,
  },
  "ca-ES-valencia": {
    changes: {
      ...catalanChanges,
      password_changed: "Ha canviat la teua contrasenya.",
      email_changed: "Ha canviat la teua adreça de correu d’accés.",
    },
    text: (venue: string, change: string, when: string) =>
      `${venue}: ${change} Canvi fet ${catalanPrefix("el", when)}${when}.\n\nSi no has sigut tu, accedix al teu compte, elimina qualsevol mètode d’accés que no reconegues i canvia la contrasenya. Si no hi pots accedir, demana a un administrador del local que et restablisca l’accés.`,
  },
} as const;
