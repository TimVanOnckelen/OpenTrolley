import type { pushEn } from "./push.en.js";

/** Nederlandse teksten voor meldingsinstellingen, Web Push en back-up terugzetten. */
export const pushNl: Record<keyof typeof pushEn, string> = {
  "notif.title": "Meldingen",
  "notif.loadError": "De meldingsinstellingen konden niet worden geladen.",
  "notif.serverDisabled":
    "Meldingen zijn op deze server uitgeschakeld door de beheerder.",
  "notif.enabled": "Stuur me meldingen",
  "notif.events": "Meld me over",
  "notif.event.item_added": "Toegevoegde artikelen",
  "notif.event.item_changed": "Gewijzigde of verwijderde artikelen",
  "notif.event.item_checked": "Afgevinkte of weer aangezette artikelen",
  "notif.event.list_cleared": "Afgeronde artikelen gewist",
  "notif.event.list_removed": "Verwijderde lijsten",
  "notif.event.member_changes": "Nieuwe leden (eigenaren en beheerders)",
  "notif.includeNames": "Artikelnamen in meldingen opnemen",
  "notif.includeNamesHint":
    "Artikelnamen gaan dan via de pushdienst van je browserleverancier. Standaard uit.",
  "notif.saveError": "Je meldingsinstellingen konden niet worden opgeslagen.",
  "notif.device": "Dit apparaat",
  "notif.push.enable": "Push inschakelen op dit apparaat",
  "notif.push.disable": "Push uitschakelen op dit apparaat",
  "notif.push.subscribed": "Push is ingeschakeld op dit apparaat.",
  "notif.push.unsubscribed": "Push is niet ingeschakeld op dit apparaat.",
  "notif.push.denied":
    "Meldingen zijn geblokkeerd voor deze site. Sta ze toe in je browserinstellingen en probeer opnieuw.",
  "notif.push.unsupported": "Deze browser ondersteunt geen pushmeldingen.",
  "notif.push.needsInstall":
    "Voeg OpenTrolley op iPhone en iPad eerst toe aan je beginscherm (Deel, dan Zet op beginscherm) en open de app daarvandaan om push in te schakelen.",
  "notif.push.notConfigured": "Push is niet beschikbaar op deze server.",
  "notif.push.error": "Push kon niet worden aangepast. Probeer opnieuw.",
  "notif.push.enabledToast": "Push ingeschakeld op dit apparaat",
  "notif.push.disabledToast": "Push uitgeschakeld op dit apparaat",
  "restore.link": "Liever terugzetten vanuit een back-up",
  "restore.back": "Liever een nieuw huishouden instellen",
  "restore.title": "Terugzetten vanuit back-up",
  "restore.intro":
    "Zet een huishouden terug uit een OpenTrolley-back-upbestand. Dit werkt alleen op een server die nog niet is ingericht.",
  "restore.file": "Back-upbestand",
  "restore.passphrase": "Wachtwoordzin",
  "restore.passphraseHint": "Alleen voor versleutelde back-ups.",
  "restore.ownerPassword": "Wachtwoord van de eigenaar",
  "restore.ownerPasswordConfirm": "Herhaal wachtwoord van de eigenaar",
  "restore.ownerPasswordHint":
    "Minstens 10 tekens. Dit wordt het wachtwoord van het eigenaaraccount uit de back-up.",
  "restore.oidc": "Ook single sign-on-koppelingen terugzetten",
  "restore.oidcHint":
    "Alleen als deze server dezelfde identiteitsprovider gebruikt. Laat anders uit.",
  "restore.note":
    "Andere leden krijgen geen wachtwoord: een beheerder maakt na het terugzetten voor elk van hen een herstellink. Sessies en pushabonnementen worden niet teruggezet.",
  "restore.check": "Back-up controleren",
  "restore.summaryTitle": "Deze back-up is geldig",
  "restore.summaryHousehold": "Huishouden: {name}",
  "restore.summaryMeta": "Gemaakt op {date} met versie {version}",
  "restore.summaryCount": "{name}: {count}",
  "restore.warning.oidc":
    "OIDC-koppelingen uit de back-up zijn niet hersteld; koppel je identiteiten opnieuw na het inloggen.",
  "restore.warning.accounts":
    "{count, plural, one {# ander account is} other {# andere accounts zijn}} hersteld zonder wachtwoord; geef elk account een herstelkoppeling via het beheerdersgedeelte.",
  "restore.warning.sessions":
    "Sessies, pushregistraties en uitnodigingen maken geen deel uit van een back-up; elk apparaat moet opnieuw inloggen en push opnieuw inschakelen.",
  "restore.warning.setting": 'Instelling "{key}" is overgeslagen.',
  "restore.warnings": "Waarschuwingen",
  "restore.confirm": "Nu terugzetten",
  "restore.editAgain": "Ander bestand kiezen",
  "restore.unreadable":
    "Dit bestand kon niet als OpenTrolley-back-up worden gelezen.",
  "error.restore_requires_fresh_server":
    "Deze server is al ingericht, dus er kan geen back-up op worden teruggezet.",
  "error.backup_invalid": "Dit bestand is geen geldige OpenTrolley-back-up.",
  "error.backup_checksum_mismatch":
    "De back-up is gewijzigd of beschadigd (controlesom klopt niet).",
  "error.backup_version_unsupported":
    "Deze back-up heeft een formaatversie die deze server niet ondersteunt.",
  "error.backup_schema_newer":
    "Deze back-up komt van een nieuwere OpenTrolley-versie. Werk eerst deze server bij.",
  "error.backup_encrypted":
    "Deze back-up is versleuteld. Vul de wachtwoordzin in.",
  "error.backup_decrypt_failed":
    "De wachtwoordzin is onjuist of de back-up is beschadigd.",
  "error.payload_too_large": "Dit back-upbestand is te groot voor deze server.",
};
