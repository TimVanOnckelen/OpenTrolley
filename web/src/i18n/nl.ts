import type { Dictionary } from "./en.js";
import { shoppingNl } from "./shopping.nl.js";
import { pushNl } from "./push.nl.js";
import { syncNl } from "./sync.nl.js";

export const nl: Dictionary = {
  "app.name": "OpenTrolley",
  "app.skipToContent": "Ga naar inhoud",
  "nav.main": "Hoofdnavigatie",
  "nav.lists": "Lijsten",
  "nav.settings": "Instellingen",
  "common.loading": "Laden",
  "common.retry": "Opnieuw proberen",
  "common.save": "Opslaan",
  "common.cancel": "Annuleren",
  "common.close": "Sluiten",
  "common.dismiss": "Sluiten",
  "common.notifications": "Meldingen",
  "common.back": "Terug naar lijsten",
  "setup.title": "Richt je huishouden in",
  "setup.intro": "Maak het eigenaaraccount voor deze server aan.",
  "setup.name": "Je naam",
  "setup.household": "Naam van het huishouden",
  "setup.submit": "Huishouden aanmaken",
  "login.title": "Aanmelden",
  "login.intro": "Meld je aan bij de server van je huishouden.",
  "login.email": "E-mailadres",
  "login.password": "Wachtwoord",
  "login.submit": "Aanmelden",
  "password.hint": "Minstens 10 tekens.",
  "login.sso": "Aanmelden met single sign-on",
  "invite.title": "Word lid van een huishouden",
  "invite.intro":
    "Je bent uitgenodigd voor {household}. Maak je account aan om verder te gaan.",
  "invite.submit": "Account aanmaken",
  "invite.invalidTitle": "Deze uitnodiging kan niet worden gebruikt",
  "invite.invalidText":
    "Ze is mogelijk verlopen, ingetrokken of al gebruikt. Vraag degene die je uitnodigde om een nieuwe link.",
  "recover.title": "Wachtwoord opnieuw instellen",
  "recover.intro":
    "Kies een nieuw wachtwoord. Op andere apparaten word je afgemeld.",
  "recover.newPassword": "Nieuw wachtwoord",
  "recover.confirm": "Herhaal nieuw wachtwoord",
  "recover.submit": "Nieuw wachtwoord instellen",
  "recover.doneTitle": "Wachtwoord bijgewerkt",
  "recover.doneText":
    "Je wachtwoord is gewijzigd en alle andere apparaten zijn afgemeld. Meld je aan met je nieuwe wachtwoord.",
  "error.generic": "Er ging iets mis. Probeer het opnieuw.",
  "error.network_error":
    "Kan de server niet bereiken. Controleer je verbinding en probeer opnieuw.",
  "error.invalid_credentials": "Ongeldig e-mailadres of wachtwoord.",
  "error.local_login_disabled":
    "Aanmelden met wachtwoord is uitgeschakeld op deze server.",
  "error.setup_already_completed": "Deze server is al ingericht.",
  "error.validation_error":
    "Controleer de velden en probeer opnieuw. Wachtwoorden hebben minstens 10 tekens en mogen niet te gangbaar zijn.",
  "error.invitation_invalid":
    "Deze uitnodiging is ongeldig, verlopen of al gebruikt.",
  "error.email_taken": "Er bestaat al een account met dit e-mailadres.",
  "error.recovery_invalid":
    "Deze herstellink is ongeldig, verlopen of al gebruikt.",
  "error.rate_limited": "Te veel pogingen. Wacht even en probeer opnieuw.",
  "error.password_mismatch": "De wachtwoorden komen niet overeen.",
  "error.account_disabled": "Dit account is uitgeschakeld.",
  "error.oidc_invite_required":
    "Single sign-on heeft een uitnodiging nodig voor nieuwe accounts. Vraag een beheerder om een uitnodigingslink.",
  "error.oidc_email_in_use":
    "Er bestaat al een account met dit e-mailadres. Meld je aan met je wachtwoord en koppel single sign-on via je instellingen.",
  "error.oidc_email_missing": "De identiteitsprovider deelde geen e-mailadres.",
  "error.oidc_email_unverified":
    "De identiteitsprovider meldt dit e-mailadres als niet geverifieerd.",
  "error.oidc_state_invalid": "De aanmeldpoging is verlopen. Begin opnieuw.",
  "error.oidc_provider_error":
    "De identiteitsprovider meldde een fout. Begin opnieuw.",
  "error.oidc_exchange_failed": "Single sign-on is mislukt. Begin opnieuw.",
  "error.oidc_provider_unavailable":
    "De identiteitsprovider is nu niet beschikbaar.",
  "lists.title": "Boodschappenlijsten",
  "lists.demoState": "Demostatus",
  "lists.state.ready": "Klaar",
  "lists.state.loading": "Laden",
  "lists.state.empty": "Leeg",
  "lists.state.error": "Fout",
  "lists.loadingLists": "Je lijsten worden geladen",
  "lists.emptyTitle": "Nog geen lijsten",
  "lists.emptyText": "Maak je eerste boodschappenlijst om te beginnen.",
  "lists.create": "Lijst maken",
  "lists.errorTitle": "Je lijsten konden niet worden geladen",
  "lists.errorText":
    "Controleer je verbinding met de server en probeer het opnieuw.",
  "lists.itemCount": "{count, plural, one {# artikel} other {# artikelen}}",
  "list.title": "Lijst {id}",
  "list.items": "Artikelen",
  "list.rename": "Lijst hernoemen",
  "list.renameName": "Naam van de lijst",
  "list.addedToast": "Artikel toegevoegd",
  "list.add": "Artikel toevoegen",
  "settings.title": "Instellingen",
  "settings.theme": "Thema",
  "settings.theme.system": "Systeem volgen",
  "settings.theme.light": "Licht",
  "settings.theme.dark": "Donker",
  "settings.language": "Taal",
  "settings.language.en": "English",
  "settings.language.nl": "Nederlands",
  "notfound.title": "Pagina niet gevonden",
  ...shoppingNl,
  ...syncNl,
  ...pushNl,
};
