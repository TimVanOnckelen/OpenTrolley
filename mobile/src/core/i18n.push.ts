/** English and Dutch strings for push notifications and notification preferences. */

export const pushEn = {
  "settings.notifications": "Notifications",
  "notif.title": "Notifications",
  "notif.server": "Server: {name}",
  "notif.push.title": "Push notifications on this device",
  "notif.push.explain":
    "OpenTrolley can tell you when someone else changes a shared list. To deliver these, your server sends the notification text (list name and, only if you allow it below, item names) through Expo's push service and Apple or Google. Nothing else leaves your server, and lists work fine without notifications.",
  "notif.push.enable": "Turn on push notifications",
  "notif.push.disable": "Turn off on this device",
  "notif.push.enabled": "Push is on for this server on this device.",
  "notif.push.off": "Push is off for this server on this device.",
  "notif.push.denied":
    "Notifications are blocked for OpenTrolley. Allow them in your device settings, then try again.",
  "notif.push.openSettings": "Open device settings",
  "notif.push.noProject":
    "This build of the app has no push project configured, so push is unavailable. If you built the app yourself, set EAS_PROJECT_ID (see website/developers/mobile.md). Notifications still work in the web app.",
  "notif.push.simulator":
    "Push notifications need a physical device, not a simulator or emulator.",
  "notif.push.unsupported": "Push notifications are not supported here.",
  "notif.push.errorToken":
    "Could not get a push token from the system. Check your connection and try again.",
  "notif.push.errorRegister":
    "The server did not accept the registration. Check your connection and try again.",
  "notif.push.serverDisabled":
    "Notifications are turned off on this server by its administrator.",
  "notif.push.unregisterFailed":
    "Turned off here, but the server could not be reached to remove the registration. It is removed when you sign out.",
  "notif.prefs.title": "What to notify me about",
  "notif.prefs.enabled": "Notifications",
  "notif.prefs.includeNames": "Show item names in notifications",
  "notif.prefs.includeNamesHint":
    "Off by default. When on, up to three item names are sent through Expo, Apple and Google.",
  "notif.prefs.serverOff":
    "Notifications are turned off on this server by its administrator.",
  "notif.prefs.error": "Could not load or save your preferences.",
  "notif.event.item_added": "Items added",
  "notif.event.item_changed": "Items changed or deleted",
  "notif.event.item_checked": "Items checked or restored",
  "notif.event.list_cleared": "Completed items cleared",
  "notif.event.list_removed": "Lists archived or deleted",
  "notif.event.member_changes": "New members (owners and admins)",
  "notif.signedOut": "Sign in to this server to manage notifications.",
};

export const pushNl: Record<keyof typeof pushEn, string> = {
  "settings.notifications": "Meldingen",
  "notif.title": "Meldingen",
  "notif.server": "Server: {name}",
  "notif.push.title": "Pushmeldingen op dit apparaat",
  "notif.push.explain":
    "OpenTrolley kan je laten weten wanneer iemand anders een gedeelde lijst wijzigt. Daarvoor stuurt je server de meldingstekst (lijstnaam en, alleen als je dat hieronder toestaat, namen van items) via de pushdienst van Expo en Apple of Google. Er verlaat verder niets je server en lijsten werken ook zonder meldingen.",
  "notif.push.enable": "Pushmeldingen aanzetten",
  "notif.push.disable": "Uitzetten op dit apparaat",
  "notif.push.enabled": "Push staat aan voor deze server op dit apparaat.",
  "notif.push.off": "Push staat uit voor deze server op dit apparaat.",
  "notif.push.denied":
    "Meldingen zijn geblokkeerd voor OpenTrolley. Sta ze toe in de instellingen van je apparaat en probeer opnieuw.",
  "notif.push.openSettings": "Open apparaatinstellingen",
  "notif.push.noProject":
    "Deze versie van de app heeft geen pushproject ingesteld, dus push is niet beschikbaar. Heb je de app zelf gebouwd, stel dan EAS_PROJECT_ID in (zie website/developers/mobile.md). Meldingen werken nog wel in de webapp.",
  "notif.push.simulator":
    "Pushmeldingen vragen een fysiek apparaat, geen simulator of emulator.",
  "notif.push.unsupported": "Pushmeldingen worden hier niet ondersteund.",
  "notif.push.errorToken":
    "Kon geen pushtoken van het systeem krijgen. Controleer je verbinding en probeer opnieuw.",
  "notif.push.errorRegister":
    "De server accepteerde de registratie niet. Controleer je verbinding en probeer opnieuw.",
  "notif.push.serverDisabled":
    "Meldingen zijn op deze server uitgezet door de beheerder.",
  "notif.push.unregisterFailed":
    "Hier uitgezet, maar de server was niet bereikbaar om de registratie te verwijderen. Die verdwijnt als je uitlogt.",
  "notif.prefs.title": "Waarover wil ik een melding",
  "notif.prefs.enabled": "Meldingen",
  "notif.prefs.includeNames": "Itemnamen tonen in meldingen",
  "notif.prefs.includeNamesHint":
    "Standaard uit. Als dit aan staat, gaan maximaal drie itemnamen via Expo, Apple en Google.",
  "notif.prefs.serverOff":
    "Meldingen zijn op deze server uitgezet door de beheerder.",
  "notif.prefs.error": "Kon je voorkeuren niet laden of opslaan.",
  "notif.event.item_added": "Items toegevoegd",
  "notif.event.item_changed": "Items gewijzigd of verwijderd",
  "notif.event.item_checked": "Items afgevinkt of hersteld",
  "notif.event.list_cleared": "Afgeronde items gewist",
  "notif.event.list_removed": "Lijsten gearchiveerd of verwijderd",
  "notif.event.member_changes": "Nieuwe leden (eigenaren en beheerders)",
  "notif.signedOut": "Meld je aan bij deze server om meldingen te beheren.",
};
