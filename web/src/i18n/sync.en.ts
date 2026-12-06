/** English strings for offline storage, synchronization status and sign-out. */
export const syncEn = {
  "sync.openFailed":
    "This device could not open its local storage. Reload the page; if it keeps happening, check that the browser allows site data (IndexedDB) for this site.",
  "sync.label": "Synchronization status",
  "sync.offline": "Offline. Changes are saved on this device.",
  "sync.offlinePending":
    "Offline. {count, plural, one {# change} other {# changes}} will sync when you are back online.",
  "sync.syncing": "Syncing…",
  "sync.resyncing": "Refreshing from the server…",
  "sync.pending":
    "{count, plural, one {# change} other {# changes}} waiting to sync.",
  "sync.synced": "All changes saved",
  "sync.error": "Sync problem. Retrying automatically.",
  "sync.authError": "Your session expired. Sign in again to sync.",
  "sync.resynced":
    "This device was out of date and was refreshed from the server. Your waiting changes were kept.",
  "sync.rejectedBanner":
    "{count, plural, one {# change} other {# changes}} could not be synced.",
  "sync.review": "Review",
  "sync.issuesTitle": "Changes that could not be synced",
  "sync.issuesHelp":
    "The server did not accept these changes. Try again, or dismiss them to discard.",
  "sync.retry": "Try again",
  "sync.dismiss": "Dismiss",
  "sync.itemPending": "Waiting to sync",
  "sync.itemRejected": "Not synced",
  "sync.requiresConnection": "This needs a connection.",
  "sync.reject.insufficient_role":
    "You no longer have permission to change this.",
  "sync.reject.entity_not_found": "This was removed on another device.",
  "sync.reject.list_not_found": "The list was removed on another device.",
  "sync.reject.list_deleted": "The list was deleted.",
  "sync.reject.validation_error":
    "The server found a problem with this change.",
  "sync.reject.limit_reached": "A limit was reached.",
  "sync.reject.retries_exhausted":
    "The server kept asking to retry; this change was not applied.",
  "sync.reject.other": "The server did not accept this change.",
  "sync.op.create": "Add {name}",
  "sync.op.update": "Edit {name}",
  "sync.op.move": "Move {name}",
  "sync.op.check": "Check {name}",
  "sync.op.uncheck": "Uncheck {name}",
  "sync.op.delete": "Delete {name}",
  "sync.op.restore": "Restore {name}",
  "sync.op.rename": "Rename {name}",
  "sync.op.archive": "Archive {name}",
  "sync.op.unarchive": "Unarchive {name}",
  "sync.op.unknown": "Change to {name}",
  "sync.unknownEntity": "an item",
  "signout.button": "Sign out",
  "signout.title": "Sign out of this device?",
  "signout.unsynced":
    "{count, plural, one {# change has} other {# changes have}} not been synced yet. Signing out deletes them from this device.",
  "signout.clean":
    "Signing out removes the cached lists and items from this device.",
  "signout.confirm": "Sign out and delete local data",
  "signout.error": "Could not sign out. Check your connection and try again.",
  "settings.account": "Account",
  "catorder.offline":
    "Changing the category order needs a connection. You can still view it.",
} as const;
