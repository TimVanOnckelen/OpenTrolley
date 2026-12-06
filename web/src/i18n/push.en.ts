/** English strings for notification settings, Web Push and backup restore. */
export const pushEn = {
  "notif.title": "Notifications",
  "notif.loadError": "Notification settings could not be loaded.",
  "notif.serverDisabled":
    "Notifications are turned off on this server by the administrator.",
  "notif.enabled": "Send me notifications",
  "notif.events": "Notify me about",
  "notif.event.item_added": "Items added",
  "notif.event.item_changed": "Items changed or removed",
  "notif.event.item_checked": "Items checked or unchecked",
  "notif.event.list_cleared": "Completed items cleared",
  "notif.event.list_removed": "Lists removed",
  "notif.event.member_changes": "Members joining (owners and admins)",
  "notif.includeNames": "Include item names in notifications",
  "notif.includeNamesHint":
    "Item names then pass through your browser vendor's push service. Off by default.",
  "notif.saveError": "Your notification settings could not be saved.",
  "notif.device": "This device",
  "notif.push.enable": "Enable push on this device",
  "notif.push.disable": "Disable push on this device",
  "notif.push.subscribed": "Push is enabled on this device.",
  "notif.push.unsubscribed": "Push is not enabled on this device.",
  "notif.push.denied":
    "Notifications are blocked for this site. Allow them in your browser settings, then try again.",
  "notif.push.unsupported": "This browser does not support push notifications.",
  "notif.push.needsInstall":
    "On iPhone and iPad, add OpenTrolley to your Home Screen first (Share, then Add to Home Screen), then open it from there to enable push.",
  "notif.push.notConfigured": "Push is not available on this server.",
  "notif.push.error": "Push could not be changed. Try again.",
  "notif.push.enabledToast": "Push enabled on this device",
  "notif.push.disabledToast": "Push disabled on this device",
  "restore.link": "Restore from a backup instead",
  "restore.back": "Set up a new household instead",
  "restore.title": "Restore from backup",
  "restore.intro":
    "Restore a household from an OpenTrolley backup file. This only works on a server that has not been set up yet.",
  "restore.file": "Backup file",
  "restore.passphrase": "Passphrase",
  "restore.passphraseHint": "Only for encrypted backups.",
  "restore.ownerPassword": "Owner password",
  "restore.ownerPasswordConfirm": "Repeat owner password",
  "restore.ownerPasswordHint":
    "At least 10 characters. This becomes the password of the owner account in the backup.",
  "restore.oidc": "Also restore single sign-on links",
  "restore.oidcHint":
    "Only if this server uses the same identity provider. Otherwise leave off.",
  "restore.note":
    "Other members get no password: an administrator creates a recovery link for each of them after the restore. Sessions and push subscriptions are not restored.",
  "restore.check": "Check backup",
  "restore.summaryTitle": "This backup is valid",
  "restore.summaryHousehold": "Household: {name}",
  "restore.summaryMeta": "Created {date} by version {version}",
  "restore.summaryCount": "{name}: {count}",
  "restore.warning.oidc":
    "OIDC identity links in the backup were not restored; link identities again after signing in.",
  "restore.warning.accounts":
    "{count, plural, one {# other account was} other {# other accounts were}} restored without a password; issue a recovery link for each from the admin area.",
  "restore.warning.sessions":
    "Sessions, push registrations and invitations are not part of a backup; every device must sign in again and re-enable push.",
  "restore.warning.setting": 'Setting "{key}" was skipped.',
  "restore.warnings": "Warnings",
  "restore.confirm": "Restore now",
  "restore.editAgain": "Choose another file",
  "restore.unreadable": "That file could not be read as an OpenTrolley backup.",
  "error.restore_requires_fresh_server":
    "This server has already been set up, so a backup cannot be restored onto it.",
  "error.backup_invalid": "This file is not a valid OpenTrolley backup.",
  "error.backup_checksum_mismatch":
    "The backup was modified or damaged (checksum mismatch).",
  "error.backup_version_unsupported":
    "This backup has a format version that this server does not support.",
  "error.backup_schema_newer":
    "This backup comes from a newer OpenTrolley version. Update this server first.",
  "error.backup_encrypted": "This backup is encrypted. Enter its passphrase.",
  "error.backup_decrypt_failed":
    "The passphrase is wrong or the backup is damaged.",
  "error.payload_too_large": "This backup file is too large for this server.",
} as const;
