import type { syncEn } from "./sync.en.js";

/** Nederlandse teksten voor offline opslag, synchronisatiestatus en uitloggen. */
export const syncNl: Record<keyof typeof syncEn, string> = {
  "sync.openFailed":
    "Dit apparaat kon de lokale opslag niet openen. Herlaad de pagina; blijft het gebeuren, controleer dan of de browser sitegegevens (IndexedDB) toestaat voor deze site.",
  "sync.label": "Synchronisatiestatus",
  "sync.offline": "Offline. Wijzigingen worden op dit apparaat bewaard.",
  "sync.offlinePending":
    "Offline. {count, plural, one {# wijziging} other {# wijzigingen}} worden gesynchroniseerd zodra je weer online bent.",
  "sync.syncing": "Synchroniseren…",
  "sync.resyncing": "Vernieuwen vanaf de server…",
  "sync.pending":
    "{count, plural, one {# wijziging wacht} other {# wijzigingen wachten}} op synchronisatie.",
  "sync.synced": "Alle wijzigingen opgeslagen",
  "sync.error": "Synchronisatieprobleem. We proberen het automatisch opnieuw.",
  "sync.authError":
    "Je sessie is verlopen. Meld je opnieuw aan om te synchroniseren.",
  "sync.resynced":
    "Dit apparaat liep achter en is vernieuwd vanaf de server. Je wachtende wijzigingen zijn bewaard.",
  "sync.rejectedBanner":
    "{count, plural, one {# wijziging kon} other {# wijzigingen konden}} niet worden gesynchroniseerd.",
  "sync.review": "Bekijken",
  "sync.issuesTitle": "Wijzigingen die niet zijn gesynchroniseerd",
  "sync.issuesHelp":
    "De server heeft deze wijzigingen niet geaccepteerd. Probeer opnieuw, of negeer ze om ze te verwijderen.",
  "sync.retry": "Opnieuw proberen",
  "sync.dismiss": "Negeren",
  "sync.itemPending": "Wacht op synchronisatie",
  "sync.itemRejected": "Niet gesynchroniseerd",
  "sync.requiresConnection": "Hiervoor is een verbinding nodig.",
  "sync.reject.insufficient_role": "Je mag dit niet meer wijzigen.",
  "sync.reject.entity_not_found": "Dit is op een ander apparaat verwijderd.",
  "sync.reject.list_not_found": "De lijst is op een ander apparaat verwijderd.",
  "sync.reject.list_deleted": "De lijst is verwijderd.",
  "sync.reject.validation_error":
    "De server vond een probleem met deze wijziging.",
  "sync.reject.limit_reached": "Een limiet is bereikt.",
  "sync.reject.retries_exhausted":
    "De server bleef om een nieuwe poging vragen; deze wijziging is niet toegepast.",
  "sync.reject.other": "De server heeft deze wijziging niet geaccepteerd.",
  "sync.op.create": "{name} toevoegen",
  "sync.op.update": "{name} wijzigen",
  "sync.op.move": "{name} verplaatsen",
  "sync.op.check": "{name} afvinken",
  "sync.op.uncheck": "{name} weer aanvinken",
  "sync.op.delete": "{name} verwijderen",
  "sync.op.restore": "{name} herstellen",
  "sync.op.rename": "{name} hernoemen",
  "sync.op.archive": "{name} archiveren",
  "sync.op.unarchive": "{name} uit archief halen",
  "sync.op.unknown": "Wijziging aan {name}",
  "sync.unknownEntity": "een item",
  "signout.button": "Uitloggen",
  "signout.title": "Uitloggen op dit apparaat?",
  "signout.unsynced":
    "{count, plural, one {# wijziging is} other {# wijzigingen zijn}} nog niet gesynchroniseerd. Bij uitloggen worden ze van dit apparaat verwijderd.",
  "signout.clean":
    "Bij uitloggen worden de lokaal bewaarde lijsten en items van dit apparaat verwijderd.",
  "signout.confirm": "Uitloggen en lokale gegevens verwijderen",
  "signout.error":
    "Uitloggen is niet gelukt. Controleer je verbinding en probeer het opnieuw.",
  "settings.account": "Account",
  "catorder.offline":
    "De volgorde van categorieën wijzigen vraagt een verbinding. Bekijken kan nog wel.",
};
