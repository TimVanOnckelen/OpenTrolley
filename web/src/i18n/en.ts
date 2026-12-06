import { shoppingEn } from "./shopping.en.js";
import { pushEn } from "./push.en.js";
import { syncEn } from "./sync.en.js";

export const en = {
  "app.name": "OpenTrolley",
  "app.skipToContent": "Skip to content",
  "nav.main": "Main navigation",
  "nav.lists": "Lists",
  "nav.settings": "Settings",
  "common.loading": "Loading",
  "common.retry": "Try again",
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.close": "Close",
  "common.dismiss": "Dismiss",
  "common.notifications": "Notifications",
  "common.back": "Back to lists",
  "setup.title": "Set up your household",
  "setup.intro": "Create the owner account for this server.",
  "setup.name": "Your name",
  "setup.household": "Household name",
  "setup.submit": "Create household",
  "login.title": "Sign in",
  "login.intro": "Sign in to your household server.",
  "login.email": "Email",
  "login.password": "Password",
  "login.submit": "Sign in",
  "password.hint": "At least 10 characters.",
  "login.sso": "Sign in with single sign-on",
  "invite.title": "Join a household",
  "invite.intro":
    "You have been invited to join {household}. Create your account to continue.",
  "invite.submit": "Create account",
  "invite.invalidTitle": "This invitation cannot be used",
  "invite.invalidText":
    "It may have expired, been revoked or already been used. Ask the person who invited you for a new link.",
  "recover.title": "Reset your password",
  "recover.intro":
    "Choose a new password. Signing in on other devices will stop.",
  "recover.newPassword": "New password",
  "recover.confirm": "Repeat new password",
  "recover.submit": "Set new password",
  "recover.doneTitle": "Password updated",
  "recover.doneText":
    "Your password was changed and all other devices were signed out. Sign in with your new password.",
  "error.generic": "Something went wrong. Try again.",
  "error.network_error":
    "Could not reach the server. Check your connection and try again.",
  "error.invalid_credentials": "Invalid email or password.",
  "error.local_login_disabled": "Password sign-in is disabled on this server.",
  "error.setup_already_completed": "This server has already been set up.",
  "error.validation_error":
    "Check the fields and try again. Passwords need at least 10 characters and must not be too common.",
  "error.invitation_invalid":
    "This invitation is invalid, expired or already used.",
  "error.email_taken": "An account with this email already exists.",
  "error.recovery_invalid":
    "This recovery link is invalid, expired or already used.",
  "error.rate_limited": "Too many attempts. Wait a moment and try again.",
  "error.password_mismatch": "The passwords do not match.",
  "error.account_disabled": "This account is disabled.",
  "error.oidc_invite_required":
    "Single sign-on needs an invitation for new accounts. Ask an administrator for an invitation link.",
  "error.oidc_email_in_use":
    "An account with this email already exists. Sign in with your password and link single sign-on from your settings.",
  "error.oidc_email_missing":
    "The identity provider did not share an email address.",
  "error.oidc_email_unverified":
    "The identity provider reports this email as unverified.",
  "error.oidc_state_invalid": "The sign-in attempt expired. Start again.",
  "error.oidc_provider_error":
    "The identity provider reported an error. Start again.",
  "error.oidc_exchange_failed": "Single sign-on failed. Start again.",
  "error.oidc_provider_unavailable":
    "The identity provider is unavailable right now.",
  "lists.title": "Shopping lists",
  "lists.demoState": "Demo state",
  "lists.state.ready": "Ready",
  "lists.state.loading": "Loading",
  "lists.state.empty": "Empty",
  "lists.state.error": "Error",
  "lists.loadingLists": "Loading your lists",
  "lists.emptyTitle": "No lists yet",
  "lists.emptyText": "Create your first shopping list to get started.",
  "lists.create": "Create list",
  "lists.errorTitle": "Could not load your lists",
  "lists.errorText": "Check your connection to the server and try again.",
  "lists.itemCount": "{count, plural, one {# item} other {# items}}",
  "list.title": "List {id}",
  "list.items": "Items",
  "list.rename": "Rename list",
  "list.renameName": "List name",
  "list.addedToast": "Item added",
  "list.add": "Add item",
  "settings.title": "Settings",
  "settings.theme": "Theme",
  "settings.theme.system": "Match system",
  "settings.theme.light": "Light",
  "settings.theme.dark": "Dark",
  "settings.language": "Language",
  "settings.language.en": "English",
  "settings.language.nl": "Nederlands",
  "notfound.title": "Page not found",
  ...shoppingEn,
  ...syncEn,
  ...pushEn,
} as const;

export type MessageKey = keyof typeof en;
export type Dictionary = Record<MessageKey, string>;
