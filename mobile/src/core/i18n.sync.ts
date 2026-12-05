/** English and Dutch strings for offline synchronization states (SYNC-02, SYNC-10). */

export const syncEn = {
  "error.needsConnection":
    "This needs a connection to the server. Try again when you are online.",
  "error.sessionExpired":
    "Your session has expired. Sign in again to make changes.",
  "error.accessRevoked":
    "Your access was removed or changed, so lists are read-only.",
  "item.rejected": "Not saved",
  "lists.pending": "Saving",
  "lists.rejected": "Not saved",
  "sync.offlinePending.one":
    "Offline. {count} change will sync when you are back online.",
  "sync.offlinePending.other":
    "Offline. {count} changes will sync when you are back online.",
  "sync.offline": "Offline. Showing the data saved on this device.",
  "sync.syncing.one": "Syncing {count} change…",
  "sync.syncing.other": "Syncing {count} changes…",
  "sync.rejected.one": "{count} change could not be saved.",
  "sync.rejected.other": "{count} changes could not be saved.",
  "sync.retry": "Try again",
  "sync.retryAll": "Try all again",
  "sync.dismiss": "Dismiss",
  "sync.dismissAll": "Dismiss all",
  "sync.resynced":
    "Your lists were refreshed from the server. Changes that were not sent yet were kept.",
  "sync.signedOut":
    "Your session has expired. Sign in again to sync. You can still view your lists.",
  "sync.signedOutPending.one": "{count} change is waiting to sync.",
  "sync.signedOutPending.other": "{count} changes are waiting to sync.",
  "sync.revoked":
    "Your access to this household was removed or changed. Lists are read-only.",
  "sync.userMismatch":
    "Another account was signed in on this device and still has unsent changes. They were not sent to this account. Sign in as that account again to send them, or discard them.",
  "sync.discardAndContinue": "Discard unsent changes",
  "sync.discardTitle": "Discard unsent changes?",
  "sync.discardBody":
    "Changes made by the previous account that were never sent will be lost for good.",
  "sync.keepUnsent": "Keep them",
  "sync.rejectedRow": "{what}: {reason}",
  "sync.reason.retries_exhausted": "the server kept refusing it",
  "sync.reason.insufficient_role": "you are not allowed to edit",
  "sync.reason.entity_not_found": "it no longer exists",
  "sync.reason.list_not_found": "the list no longer exists",
  "sync.reason.list_deleted": "the list was deleted",
  "sync.reason.validation_error": "the server did not accept the values",
  "sync.reason.limit_reached": "a limit was reached",
  "sync.reason.invalid_reference": "something it refers to no longer exists",
  "sync.reason.equivalent_item_unit_mismatch":
    "an equivalent item has a different unit",
  "sync.reason.other": "the server rejected it",
  "sync.what.item.create": "Add item",
  "sync.what.item.update": "Edit item",
  "sync.what.item.move": "Move item",
  "sync.what.item.check": "Check item",
  "sync.what.item.uncheck": "Uncheck item",
  "sync.what.item.delete": "Delete item",
  "sync.what.item.restore": "Restore item",
  "sync.what.list.create": "Create list",
  "sync.what.list.rename": "Rename list",
  "sync.what.list.move": "Move list",
  "sync.what.list.archive": "Archive list",
  "sync.what.list.unarchive": "Unarchive list",
  "sync.what.list.delete": "Delete list",
  "sync.what.list.restore": "Restore list",
  "sync.what.other": "Change",
  "sync.unsynced.title": "Changes not synced yet",
  "sync.unsynced.body.one":
    "{count} change has not reached the server yet. If you continue it is lost.",
  "sync.unsynced.body.other":
    "{count} changes have not reached the server yet. If you continue they are lost.",
  "sync.unsynced.syncFirst": "Sync first",
  "sync.unsynced.discard": "Discard and continue",
  "sync.unsynced.stillWaiting.one":
    "Could not sync. {count} change is still waiting.",
  "sync.unsynced.stillWaiting.other":
    "Could not sync. {count} changes are still waiting.",
} as const;

export const syncNl: Record<keyof typeof syncEn, string> = {
  "error.needsConnection":
    "Hiervoor is een verbinding met de server nodig. Probeer het opnieuw als je online bent.",
  "error.sessionExpired":
    "Je sessie is verlopen. Meld je opnieuw aan om wijzigingen te maken.",
  "error.accessRevoked":
    "Je toegang is ingetrokken of gewijzigd, dus lijsten zijn alleen-lezen.",
  "item.rejected": "Niet opgeslagen",
  "lists.pending": "Opslaan",
  "lists.rejected": "Niet opgeslagen",
  "sync.offlinePending.one":
    "Offline. {count} wijziging wordt gesynchroniseerd zodra je weer online bent.",
  "sync.offlinePending.other":
    "Offline. {count} wijzigingen worden gesynchroniseerd zodra je weer online bent.",
  "sync.offline":
    "Offline. De op dit apparaat opgeslagen gegevens worden getoond.",
  "sync.syncing.one": "{count} wijziging synchroniseren…",
  "sync.syncing.other": "{count} wijzigingen synchroniseren…",
  "sync.rejected.one": "{count} wijziging kon niet worden opgeslagen.",
  "sync.rejected.other": "{count} wijzigingen konden niet worden opgeslagen.",
  "sync.retry": "Opnieuw proberen",
  "sync.retryAll": "Alles opnieuw proberen",
  "sync.dismiss": "Negeren",
  "sync.dismissAll": "Alles negeren",
  "sync.resynced":
    "Je lijsten zijn vernieuwd vanaf de server. Wijzigingen die nog niet verstuurd waren, zijn bewaard.",
  "sync.signedOut":
    "Je sessie is verlopen. Meld je opnieuw aan om te synchroniseren. Je kunt je lijsten nog bekijken.",
  "sync.signedOutPending.one": "{count} wijziging wacht op synchronisatie.",
  "sync.signedOutPending.other":
    "{count} wijzigingen wachten op synchronisatie.",
  "sync.revoked":
    "Je toegang tot dit huishouden is ingetrokken of gewijzigd. Lijsten zijn alleen-lezen.",
  "sync.userMismatch":
    "Een ander account was op dit apparaat ingelogd en heeft nog niet verzonden wijzigingen. Die zijn niet naar dit account gestuurd. Log opnieuw in met dat account om ze te verzenden, of gooi ze weg.",
  "sync.discardAndContinue": "Niet-verzonden wijzigingen weggooien",
  "sync.discardTitle": "Niet-verzonden wijzigingen weggooien?",
  "sync.discardBody":
    "Wijzigingen van het vorige account die nog niet zijn verzonden gaan definitief verloren.",
  "sync.keepUnsent": "Bewaren",
  "sync.rejectedRow": "{what}: {reason}",
  "sync.reason.retries_exhausted": "de server bleef het weigeren",
  "sync.reason.insufficient_role": "je mag niet bewerken",
  "sync.reason.entity_not_found": "het bestaat niet meer",
  "sync.reason.list_not_found": "de lijst bestaat niet meer",
  "sync.reason.list_deleted": "de lijst is verwijderd",
  "sync.reason.validation_error": "de server accepteerde de waarden niet",
  "sync.reason.limit_reached": "een limiet is bereikt",
  "sync.reason.invalid_reference":
    "iets waarnaar verwezen wordt bestaat niet meer",
  "sync.reason.equivalent_item_unit_mismatch":
    "een gelijkwaardig item heeft een andere eenheid",
  "sync.reason.other": "de server weigerde het",
  "sync.what.item.create": "Item toevoegen",
  "sync.what.item.update": "Item bewerken",
  "sync.what.item.move": "Item verplaatsen",
  "sync.what.item.check": "Item afvinken",
  "sync.what.item.uncheck": "Item weer openen",
  "sync.what.item.delete": "Item verwijderen",
  "sync.what.item.restore": "Item herstellen",
  "sync.what.list.create": "Lijst maken",
  "sync.what.list.rename": "Lijst hernoemen",
  "sync.what.list.move": "Lijst verplaatsen",
  "sync.what.list.archive": "Lijst archiveren",
  "sync.what.list.unarchive": "Lijst dearchiveren",
  "sync.what.list.delete": "Lijst verwijderen",
  "sync.what.list.restore": "Lijst herstellen",
  "sync.what.other": "Wijziging",
  "sync.unsynced.title": "Wijzigingen nog niet gesynchroniseerd",
  "sync.unsynced.body.one":
    "{count} wijziging heeft de server nog niet bereikt. Als je doorgaat gaat die verloren.",
  "sync.unsynced.body.other":
    "{count} wijzigingen hebben de server nog niet bereikt. Als je doorgaat gaan ze verloren.",
  "sync.unsynced.syncFirst": "Eerst synchroniseren",
  "sync.unsynced.discard": "Negeren en doorgaan",
  "sync.unsynced.stillWaiting.one":
    "Synchroniseren mislukt. {count} wijziging wacht nog.",
  "sync.unsynced.stillWaiting.other":
    "Synchroniseren mislukt. {count} wijzigingen wachten nog.",
};
