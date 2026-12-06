import { listsEn, listsNl } from "./i18n.lists";
import { pushEn, pushNl } from "./i18n.push";
import { syncEn, syncNl } from "./i18n.sync";

export const LOCALES = ["en", "nl"] as const;
export type Locale = (typeof LOCALES)[number];

const en = {
  "tabs.lists": "Lists",
  "tabs.settings": "Settings",
  "common.cancel": "Cancel",
  "common.save": "Save",
  "common.remove": "Remove",
  "common.retry": "Try again",
  "common.loading": "Loading…",
  "common.continue": "Continue",
  "lists.title": "Lists",
  "lists.empty.title": "No lists yet",
  "lists.empty.body": "Create a list to start planning your shopping.",
  "lists.signedOut.title": "Sign in to see your lists",
  "lists.noServer.title": "Connect to a server",
  "lists.noServer.body": "Add your OpenTrolley server to get started.",
  "lists.error.title": "Could not load lists",
  "settings.title": "Settings",
  "settings.servers": "Servers",
  "settings.servers.add": "Add server",
  "settings.servers.active": "Active",
  "settings.servers.switch": "Switch to this server",
  "settings.servers.rename": "Rename",
  "settings.servers.remove": "Remove server",
  "settings.servers.removeConfirm":
    "Remove “{name}”? Its sign-in and all data cached on this device for it will be deleted.",
  "settings.servers.insecure": "Unencrypted connection (local network)",
  "settings.account": "Account",
  "settings.signIn": "Sign in",
  "settings.signOut": "Sign out",
  "settings.sessions": "Devices and sessions",
  "settings.theme": "Theme",
  "settings.theme.system": "System",
  "settings.theme.light": "Light",
  "settings.theme.dark": "Dark",
  "settings.language": "Language",
  "settings.language.system": "System",
  "server.add.title": "Add server",
  "server.add.url": "Server address",
  "server.add.urlHint": "https://trolley.example.com",
  "server.add.name": "Name (optional)",
  "server.add.scan": "Scan setup QR code",
  "server.add.check": "Check and add server",
  "server.add.checking": "Checking server…",
  "server.add.insecureWarning":
    "This address uses unencrypted http. Only continue if the server is on your own local network.",
  "server.add.insecureConfirm": "Use unencrypted connection",
  "server.add.success": "Server added",
  "server.scan.title": "Scan setup QR",
  "server.scan.permission": "Camera access is needed to scan a setup QR code.",
  "server.scan.grant": "Allow camera",
  "server.scan.hint":
    "Point the camera at the QR code shown in the server setup or admin screen.",
  "error.url.empty": "Enter the address of your OpenTrolley server.",
  "error.url.malformed":
    "That does not look like a valid address. Example: https://trolley.example.com",
  "error.url.unsupported_scheme":
    "Only https:// (or http:// on your local network) addresses are supported.",
  "error.url.credentials_in_url":
    "Remove the username and password from the address.",
  "error.url.insecure_not_allowed":
    "Servers on the internet must use https://. Use http:// only for localhost or addresses on your home network.",
  "error.probe.unreachable":
    "Could not reach the server. Check the address, your connection and that the server is running.",
  "error.probe.timeout":
    "The server took too long to answer. Check the address and try again.",
  "error.probe.http_error":
    "The server responded with an error. Try again in a moment.",
  "error.probe.not_opentrolley":
    "This address answered, but it does not look like an OpenTrolley server. Check the address and any reverse-proxy path.",
  "error.probe.incompatible":
    "This server runs an API version this app cannot use. Update the app or the server.",
  "error.qr.not_opentrolley": "This QR code is not an OpenTrolley setup code.",
  "error.qr.malformed": "The QR code could not be read.",
  "error.qr.missing_url": "The QR code does not contain a server address.",
  "error.qr.contains_secret":
    "This QR code contains credentials and was refused for safety.",
  "error.qr.unexpected_params":
    "This QR code has unexpected content and was refused.",
  "error.qr.invalid_url": "The server address in this QR code is not valid.",
  "error.profile.duplicate": "This server has already been added.",
  "error.profile.not_found": "That server no longer exists.",
  "error.profile.name_empty": "Enter a name.",
  "error.auth.invalid_credentials": "Wrong email or password.",
  "error.auth.rate_limited": "Too many attempts. Wait a moment and try again.",
  "error.auth.network": "Could not reach the server.",
  "error.auth.server": "The server reported a problem. Try again later.",
  "error.auth.signed_out": "Your session ended. Please sign in again.",
  "error.generic": "Something went wrong.",
  "login.title": "Sign in",
  "login.server": "Server: {name}",
  "login.email": "Email",
  "login.password": "Password",
  "login.submit": "Sign in",
  "sessions.title": "Devices and sessions",
  "sessions.current": "This device",
  "sessions.revoke": "Revoke",
  "sessions.revokeConfirm": "Sign out “{name}”?",
  "sessions.unknownDevice": "Unknown device",
  "sessions.lastUsed": "Last used {date}",
  "sessions.empty": "No other sessions.",
  ...listsEn,
  ...syncEn,
  ...pushEn,
} as const;

export type MessageKey = keyof typeof en;

const nl: Record<MessageKey, string> = {
  "tabs.lists": "Lijsten",
  "tabs.settings": "Instellingen",
  "common.cancel": "Annuleren",
  "common.save": "Opslaan",
  "common.remove": "Verwijderen",
  "common.retry": "Opnieuw proberen",
  "common.loading": "Laden…",
  "common.continue": "Doorgaan",
  "lists.title": "Lijsten",
  "lists.empty.title": "Nog geen lijsten",
  "lists.empty.body": "Maak een lijst om je boodschappen te plannen.",
  "lists.signedOut.title": "Meld je aan om je lijsten te zien",
  "lists.noServer.title": "Verbind met een server",
  "lists.noServer.body": "Voeg je OpenTrolley-server toe om te beginnen.",
  "lists.error.title": "Lijsten laden mislukt",
  "settings.title": "Instellingen",
  "settings.servers": "Servers",
  "settings.servers.add": "Server toevoegen",
  "settings.servers.active": "Actief",
  "settings.servers.switch": "Naar deze server wisselen",
  "settings.servers.rename": "Hernoemen",
  "settings.servers.remove": "Server verwijderen",
  "settings.servers.removeConfirm":
    "“{name}” verwijderen? De aanmelding en alle voor deze server op dit apparaat opgeslagen gegevens worden gewist.",
  "settings.servers.insecure": "Onversleutelde verbinding (lokaal netwerk)",
  "settings.account": "Account",
  "settings.signIn": "Aanmelden",
  "settings.signOut": "Afmelden",
  "settings.sessions": "Apparaten en sessies",
  "settings.theme": "Thema",
  "settings.theme.system": "Systeem",
  "settings.theme.light": "Licht",
  "settings.theme.dark": "Donker",
  "settings.language": "Taal",
  "settings.language.system": "Systeem",
  "server.add.title": "Server toevoegen",
  "server.add.url": "Serveradres",
  "server.add.urlHint": "https://trolley.voorbeeld.nl",
  "server.add.name": "Naam (optioneel)",
  "server.add.scan": "Setup-QR-code scannen",
  "server.add.check": "Server controleren en toevoegen",
  "server.add.checking": "Server controleren…",
  "server.add.insecureWarning":
    "Dit adres gebruikt onversleuteld http. Ga alleen verder als de server op je eigen lokale netwerk staat.",
  "server.add.insecureConfirm": "Onversleutelde verbinding gebruiken",
  "server.add.success": "Server toegevoegd",
  "server.scan.title": "Setup-QR scannen",
  "server.scan.permission":
    "Cameratoegang is nodig om een setup-QR-code te scannen.",
  "server.scan.grant": "Camera toestaan",
  "server.scan.hint":
    "Richt de camera op de QR-code in het setup- of beheerscherm van de server.",
  "error.url.empty": "Vul het adres van je OpenTrolley-server in.",
  "error.url.malformed":
    "Dit lijkt geen geldig adres. Voorbeeld: https://trolley.voorbeeld.nl",
  "error.url.unsupported_scheme":
    "Alleen adressen met https:// (of http:// op je lokale netwerk) worden ondersteund.",
  "error.url.credentials_in_url":
    "Verwijder de gebruikersnaam en het wachtwoord uit het adres.",
  "error.url.insecure_not_allowed":
    "Servers op internet moeten https:// gebruiken. Gebruik http:// alleen voor localhost of adressen op je thuisnetwerk.",
  "error.probe.unreachable":
    "Kan de server niet bereiken. Controleer het adres, je verbinding en of de server draait.",
  "error.probe.timeout":
    "De server reageerde te traag. Controleer het adres en probeer opnieuw.",
  "error.probe.http_error":
    "De server gaf een foutmelding. Probeer het zo opnieuw.",
  "error.probe.not_opentrolley":
    "Dit adres antwoordt, maar lijkt geen OpenTrolley-server. Controleer het adres en een eventueel reverse-proxypad.",
  "error.probe.incompatible":
    "Deze server gebruikt een API-versie die deze app niet ondersteunt. Werk de app of de server bij.",
  "error.qr.not_opentrolley": "Deze QR-code is geen OpenTrolley-setupcode.",
  "error.qr.malformed": "De QR-code kon niet worden gelezen.",
  "error.qr.missing_url": "De QR-code bevat geen serveradres.",
  "error.qr.contains_secret":
    "Deze QR-code bevat inloggegevens en is om veiligheidsredenen geweigerd.",
  "error.qr.unexpected_params":
    "Deze QR-code bevat onverwachte inhoud en is geweigerd.",
  "error.qr.invalid_url": "Het serveradres in deze QR-code is ongeldig.",
  "error.profile.duplicate": "Deze server is al toegevoegd.",
  "error.profile.not_found": "Deze server bestaat niet meer.",
  "error.profile.name_empty": "Vul een naam in.",
  "error.auth.invalid_credentials": "Onjuist e-mailadres of wachtwoord.",
  "error.auth.rate_limited": "Te veel pogingen. Wacht even en probeer opnieuw.",
  "error.auth.network": "Kan de server niet bereiken.",
  "error.auth.server":
    "De server meldt een probleem. Probeer het later opnieuw.",
  "error.auth.signed_out": "Je sessie is beëindigd. Meld je opnieuw aan.",
  "error.generic": "Er ging iets mis.",
  "login.title": "Aanmelden",
  "login.server": "Server: {name}",
  "login.email": "E-mailadres",
  "login.password": "Wachtwoord",
  "login.submit": "Aanmelden",
  "sessions.title": "Apparaten en sessies",
  "sessions.current": "Dit apparaat",
  "sessions.revoke": "Intrekken",
  "sessions.revokeConfirm": "“{name}” afmelden?",
  "sessions.unknownDevice": "Onbekend apparaat",
  "sessions.lastUsed": "Laatst gebruikt {date}",
  "sessions.empty": "Geen andere sessies.",
  ...listsNl,
  ...syncNl,
  ...pushNl,
};

export const dictionaries: Record<Locale, Record<MessageKey, string>> = {
  en,
  nl,
};

/** Maps a device locale tag ("nl-BE", "en_US") to a supported locale, defaulting to English. */
export function resolveLocale(tag: string | null | undefined): Locale {
  const lang = (tag ?? "").toLowerCase().split(/[-_]/)[0];
  return (LOCALES as readonly string[]).includes(lang ?? "")
    ? (lang as Locale)
    : "en";
}

export type Translator = (
  key: MessageKey,
  params?: Record<string, string | number>,
) => string;

export function createTranslator(locale: Locale): Translator {
  const dict = dictionaries[locale];
  return (key, params) => {
    const template = dict[key] ?? en[key];
    return params
      ? template.replace(/\{(\w+)\}/g, (_, k: string) =>
          String(params[k] ?? `{${k}}`),
        )
      : template;
  };
}

/** Picks the `.one` / `.other` variant of a plural message key for `count`. */
export function pluralKey<B extends string>(
  locale: Locale,
  base: B,
  count: number,
): `${B}.one` | `${B}.other` {
  return new Intl.PluralRules(locale).select(count) === "one"
    ? `${base}.one`
    : `${base}.other`;
}
