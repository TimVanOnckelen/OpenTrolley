import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Locale = "en" | "nl";

const en = {
  "app.title": "OpenTrolley admin",
  "app.nav": "Admin navigation",
  "app.skip": "Skip to content",
  "app.language": "Language",
  "app.theme": "Theme: {mode}",
  "app.themeHint": "Theme: {mode}. Activate to change.",
  "app.loading": "Loading…",
  "app.retry": "Try again",
  "app.error": "Something went wrong",
  "app.errorDetail": "The request failed ({code}). Please try again.",
  "app.cancel": "Cancel",
  "app.confirm": "Confirm",
  "app.close": "Close",
  "app.copy": "Copy",
  "app.copied": "Copied to clipboard",
  "app.copyFailed": "Copy failed; select the text and copy it manually.",
  "app.save": "Save",
  "app.saved": "Saved",
  "app.create": "Create",
  "app.revoke": "Revoke",
  "app.remove": "Remove",
  "app.delete": "Delete",
  "app.none": "None",
  "app.yes": "Yes",
  "app.no": "No",
  "nav.members": "Members",
  "nav.invites": "Invites",
  "nav.recovery": "Recovery",
  "nav.categories": "Categories",
  "nav.settings": "Settings",
  "nav.status": "Status",
  "role.owner": "Owner",
  "role.admin": "Admin",
  "role.editor": "Editor",
  "role.viewer": "Viewer",
  "forbidden.title": "Administrator access required",
  "forbidden.text":
    "Only owners and admins can use this area. Ask an owner or admin of your household for help.",
  "forbidden.back": "Back to the app",
  "members.title": "Members",
  "members.lead":
    "Change roles, disable access or remove people. Owners must transfer ownership before they can be changed.",
  "members.empty": "No members yet.",
  "members.name": "Name",
  "members.email": "Email",
  "members.role": "Role",
  "members.status": "Status",
  "members.actions": "Actions",
  "members.active": "Active",
  "members.disabled": "Disabled",
  "members.roleFor": "Role of {name}",
  "members.disable": "Disable",
  "members.enable": "Enable",
  "members.remove": "Remove",
  "members.transfer": "Make owner",
  "members.you": "(you)",
  "members.roleChanged": "Role changed for {name}",
  "members.disabledDone": "{name} was disabled",
  "members.enabledDone": "{name} was enabled",
  "members.removedDone": "{name} was removed",
  "members.transferred": "Ownership transferred to {name}",
  "members.confirmRemove": "Remove {name}?",
  "members.confirmRemoveText":
    "{name} loses access immediately. Their history stays attributed to their name.",
  "members.confirmTransfer": "Transfer ownership to {name}?",
  "members.confirmTransferText":
    "{name} becomes the owner. You are demoted to admin and can no longer manage owners or export backups.",
  "invites.title": "Invitations",
  "invites.lead":
    "Create a link or QR code to share manually. No email is sent.",
  "invites.role": "Role",
  "invites.label": "Label (optional)",
  "invites.maxUses": "Maximum uses",
  "invites.expires": "Valid for (hours)",
  "invites.create": "Create invitation",
  "invites.created": "Invitation created",
  "invites.createdText":
    "Share this link or QR code. The link is shown only once.",
  "invites.link": "Invitation link",
  "invites.qr": "QR code for the invitation",
  "invites.list": "Existing invitations",
  "invites.empty": "No invitations yet.",
  "invites.uses": "{used} of {max} used",
  "invites.expiresAt": "Expires {date}",
  "invites.revoked": "Invitation revoked",
  "invites.status.active": "Active",
  "invites.status.expired": "Expired",
  "invites.status.revoked": "Revoked",
  "invites.status.exhausted": "Used up",
  "recovery.title": "Recovery links",
  "recovery.lead":
    "Issue a single-use link that lets a member set a new password. Share it manually.",
  "recovery.member": "Member",
  "recovery.expires": "Valid for (hours)",
  "recovery.create": "Create recovery link",
  "recovery.created": "Recovery link created",
  "recovery.createdText":
    "Share this link with {name}. It works once and is shown only now.",
  "recovery.link": "Recovery link",
  "recovery.list": "Recovery links",
  "recovery.empty": "No recovery links yet.",
  "recovery.revoked": "Recovery link revoked",
  "recovery.noMembers": "There are no members you can issue a link for.",
  "recovery.status.active": "Active",
  "recovery.status.used": "Used",
  "recovery.status.revoked": "Revoked",
  "recovery.status.expired": "Expired",
  "categories.title": "Category defaults",
  "categories.lead":
    "Household default categories. Built-in categories can be renamed, hidden or reordered; custom ones can also be deleted.",
  "categories.empty": "No categories.",
  "categories.name": "Name",
  "categories.icon": "Icon key",
  "categories.hidden": "Hidden",
  "categories.moveUp": "Move {name} up",
  "categories.moveDown": "Move {name} down",
  "categories.rename": "Rename",
  "categories.hide": "Hide",
  "categories.show": "Show",
  "categories.builtIn": "Built-in",
  "categories.custom": "Custom",
  "categories.newTitle": "New custom category",
  "categories.newLabel": "Name",
  "categories.newIcon": "Icon key",
  "categories.add": "Add category",
  "categories.added": "Category added",
  "categories.updated": "Category updated",
  "categories.deleted": "Category deleted; {count} items moved to Other",
  "categories.confirmDelete": "Delete {name}?",
  "categories.confirmDeleteText":
    "Items in this category are moved to Other. This cannot be undone.",
  "categories.editTitle": "Edit {name}",
  "categories.resetName": "Leave empty to use the default name.",
  "settings.title": "Settings",
  "settings.lead":
    "Values set by environment variables are locked. Secrets are write-only and are never shown again.",
  "settings.household": "Household",
  "settings.householdName": "Household name",
  "settings.retention": "Retention",
  "settings.retentionLead":
    "Cleanup runs daily. Active items and unsent changes are never removed.",
  "settings.completedItemsDays": "Keep completed items (days)",
  "settings.activityDays": "Keep activity history (days)",
  "settings.tombstoneDays": "Keep deletion markers (days, minimum {min})",
  "settings.oidc": "Single sign-on (OIDC)",
  "settings.oidcLead":
    "OIDC is configured with environment variables and shown here read-only.",
  "settings.oidcIssuer": "Issuer",
  "settings.oidcClientId": "Client ID",
  "settings.oidcClientSecret": "Client secret",
  "settings.oidcButtonLabel": "Button label",
  "settings.push": "Push notifications",
  "settings.pushLead":
    "Credentials for Web Push and Expo push. Delivery is added with the notification feature.",
  "settings.vapidPublicKey": "VAPID public key",
  "settings.vapidPrivateKey": "VAPID private key",
  "settings.vapidSubject": "VAPID subject (mailto: or URL)",
  "settings.expoAccessToken": "Expo access token",
  "settings.locked": "Locked by environment variable {env}",
  "settings.lockedBadge": "Locked",
  "settings.secretSet": "Set (hidden)",
  "settings.secretUnset": "Not set",
  "settings.secretReplace": "Enter a new value to replace it",
  "settings.secretClear": "Clear",
  "settings.notConfigured": "Not configured",
  "settings.saved": "Settings saved",
  "settings.tombstoneMin": "Deletion markers must be kept at least {min} days.",
  "settings.maintenance": "Maintenance",
  "settings.clearRecents": "Clear learned recents",
  "settings.clearRecentsText":
    "Removes the learned suggestions for the whole household. List items and favorites are not affected.",
  "settings.confirmRecents": "Clear all learned recents?",
  "settings.confirmRecentsText":
    "Items on lists and favorites stay. Suggestions start learning again from scratch.",
  "settings.recentsCleared": "{count} recents cleared",
  "backup.title": "Backup",
  "backup.lead":
    "Download a complete JSON backup of your household (lists, items, categories, members without passwords, favorites, recents and activity). Passwords, sessions, invitations and push registrations are never included. A JSON backup does not replace database backups.",
  "backup.passphrase": "Passphrase (optional)",
  "backup.passphraseHint":
    "Encrypts the file with AES-256-GCM. Without it the backup is readable by anyone who gets the file; there is no way to recover a lost passphrase.",
  "backup.oidc": "Include single sign-on identity links",
  "backup.oidcWarning":
    "Warning: the file will contain identity provider subject ids. Restoring them is optional and explicit, but keep the file private.",
  "backup.download": "Download backup",
  "backup.done": "Backup downloaded",
  "backup.restoreNote":
    "To restore, start a fresh server and use the restore option on the setup screen, or run the restore CLI (see the operations guide in the documentation).",
  "status.title": "Status",
  "status.lead": "Health, data and maintenance jobs.",
  "status.version": "Version",
  "status.database": "Database",
  "status.dbOk": "Reachable",
  "status.dbDown": "Unreachable",
  "status.migrations": "Migrations",
  "status.migrationsValue": "{applied} applied, {pending} pending",
  "status.oidc": "Single sign-on",
  "status.webPush": "Web Push",
  "status.expoPush": "Expo push",
  "status.configured": "Configured",
  "status.notConfigured": "Not configured",
  "status.purged": "Sync purge horizon",
  "status.counts": "Household data",
  "status.count.members": "Members",
  "status.count.lists": "Lists",
  "status.count.activeItems": "Open items",
  "status.count.completedItems": "Completed items",
  "status.count.tombstones": "Deleted items awaiting purge",
  "status.count.activityEvents": "Activity events",
  "status.count.recents": "Learned recents",
  "status.jobs": "Maintenance jobs",
  "status.job.retention-cleanup": "Retention cleanup",
  "status.job.auth-cleanup": "Sign-in data cleanup",
  "status.schedule": "Schedule: {cron}",
  "status.lastRun": "Last run: {when}",
  "status.never": "never",
  "status.runNow": "Run now",
  "status.runDone": "Job finished: {status}",
  "status.runs": "Recent job runs",
  "status.runsEmpty": "No job runs recorded yet.",
  "status.run.job": "Job",
  "status.run.trigger": "Trigger",
  "status.run.status": "Status",
  "status.run.started": "Started",
  "status.run.finished": "Finished",
  "status.run.counts": "Counts",
  "status.run.running": "Running",
  "status.run.success": "Success",
  "status.run.failed": "Failed",
  "status.trigger.manual": "Manual",
  "status.trigger.schedule": "Scheduled",
} as const;

export type MessageKey = keyof typeof en;

const nl: Record<MessageKey, string> = {
  "app.title": "OpenTrolley beheer",
  "app.nav": "Beheernavigatie",
  "app.skip": "Ga naar inhoud",
  "app.language": "Taal",
  "app.theme": "Thema: {mode}",
  "app.themeHint": "Thema: {mode}. Activeer om te wisselen.",
  "app.loading": "Laden…",
  "app.retry": "Opnieuw proberen",
  "app.error": "Er ging iets mis",
  "app.errorDetail": "Het verzoek is mislukt ({code}). Probeer het opnieuw.",
  "app.cancel": "Annuleren",
  "app.confirm": "Bevestigen",
  "app.close": "Sluiten",
  "app.copy": "Kopiëren",
  "app.copied": "Gekopieerd naar klembord",
  "app.copyFailed":
    "Kopiëren mislukt; selecteer de tekst en kopieer handmatig.",
  "app.save": "Opslaan",
  "app.saved": "Opgeslagen",
  "app.create": "Aanmaken",
  "app.revoke": "Intrekken",
  "app.remove": "Verwijderen",
  "app.delete": "Verwijderen",
  "app.none": "Geen",
  "app.yes": "Ja",
  "app.no": "Nee",
  "nav.members": "Leden",
  "nav.invites": "Uitnodigingen",
  "nav.recovery": "Herstel",
  "nav.categories": "Categorieën",
  "nav.settings": "Instellingen",
  "nav.status": "Status",
  "role.owner": "Eigenaar",
  "role.admin": "Beheerder",
  "role.editor": "Bewerker",
  "role.viewer": "Lezer",
  "forbidden.title": "Beheerderstoegang vereist",
  "forbidden.text":
    "Alleen eigenaren en beheerders kunnen dit gedeelte gebruiken. Vraag een eigenaar of beheerder van je huishouden om hulp.",
  "forbidden.back": "Terug naar de app",
  "members.title": "Leden",
  "members.lead":
    "Wijzig rollen, blokkeer toegang of verwijder mensen. Eigenaren moeten eerst het eigenaarschap overdragen voordat ze gewijzigd kunnen worden.",
  "members.empty": "Nog geen leden.",
  "members.name": "Naam",
  "members.email": "E-mail",
  "members.role": "Rol",
  "members.status": "Status",
  "members.actions": "Acties",
  "members.active": "Actief",
  "members.disabled": "Geblokkeerd",
  "members.roleFor": "Rol van {name}",
  "members.disable": "Blokkeren",
  "members.enable": "Deblokkeren",
  "members.remove": "Verwijderen",
  "members.transfer": "Eigenaar maken",
  "members.you": "(jij)",
  "members.roleChanged": "Rol van {name} gewijzigd",
  "members.disabledDone": "{name} is geblokkeerd",
  "members.enabledDone": "{name} is gedeblokkeerd",
  "members.removedDone": "{name} is verwijderd",
  "members.transferred": "Eigenaarschap overgedragen aan {name}",
  "members.confirmRemove": "{name} verwijderen?",
  "members.confirmRemoveText":
    "{name} verliest direct toegang. De geschiedenis blijft onder hun naam staan.",
  "members.confirmTransfer": "Eigenaarschap overdragen aan {name}?",
  "members.confirmTransferText":
    "{name} wordt eigenaar. Jij wordt beheerder en kunt geen eigenaren meer beheren of back-ups exporteren.",
  "invites.title": "Uitnodigingen",
  "invites.lead":
    "Maak een link of QR-code om zelf te delen. Er wordt geen e-mail verstuurd.",
  "invites.role": "Rol",
  "invites.label": "Label (optioneel)",
  "invites.maxUses": "Maximaal aantal keren",
  "invites.expires": "Geldig voor (uren)",
  "invites.create": "Uitnodiging maken",
  "invites.created": "Uitnodiging gemaakt",
  "invites.createdText":
    "Deel deze link of QR-code. De link wordt maar één keer getoond.",
  "invites.link": "Uitnodigingslink",
  "invites.qr": "QR-code voor de uitnodiging",
  "invites.list": "Bestaande uitnodigingen",
  "invites.empty": "Nog geen uitnodigingen.",
  "invites.uses": "{used} van {max} gebruikt",
  "invites.expiresAt": "Verloopt {date}",
  "invites.revoked": "Uitnodiging ingetrokken",
  "invites.status.active": "Actief",
  "invites.status.expired": "Verlopen",
  "invites.status.revoked": "Ingetrokken",
  "invites.status.exhausted": "Opgebruikt",
  "recovery.title": "Herstellinks",
  "recovery.lead":
    "Maak een eenmalige link waarmee een lid een nieuw wachtwoord instelt. Deel de link zelf.",
  "recovery.member": "Lid",
  "recovery.expires": "Geldig voor (uren)",
  "recovery.create": "Herstellink maken",
  "recovery.created": "Herstellink gemaakt",
  "recovery.createdText":
    "Deel deze link met {name}. Hij werkt één keer en wordt alleen nu getoond.",
  "recovery.link": "Herstellink",
  "recovery.list": "Herstellinks",
  "recovery.empty": "Nog geen herstellinks.",
  "recovery.revoked": "Herstellink ingetrokken",
  "recovery.noMembers": "Er zijn geen leden waarvoor je een link kunt maken.",
  "recovery.status.active": "Actief",
  "recovery.status.used": "Gebruikt",
  "recovery.status.revoked": "Ingetrokken",
  "recovery.status.expired": "Verlopen",
  "categories.title": "Standaardcategorieën",
  "categories.lead":
    "Standaardcategorieën van het huishouden. Ingebouwde categorieën kunnen hernoemd, verborgen of verplaatst worden; eigen categorieën kunnen ook verwijderd worden.",
  "categories.empty": "Geen categorieën.",
  "categories.name": "Naam",
  "categories.icon": "Icoonsleutel",
  "categories.hidden": "Verborgen",
  "categories.moveUp": "{name} omhoog",
  "categories.moveDown": "{name} omlaag",
  "categories.rename": "Hernoemen",
  "categories.hide": "Verbergen",
  "categories.show": "Tonen",
  "categories.builtIn": "Ingebouwd",
  "categories.custom": "Eigen",
  "categories.newTitle": "Nieuwe eigen categorie",
  "categories.newLabel": "Naam",
  "categories.newIcon": "Icoonsleutel",
  "categories.add": "Categorie toevoegen",
  "categories.added": "Categorie toegevoegd",
  "categories.updated": "Categorie bijgewerkt",
  "categories.deleted":
    "Categorie verwijderd; {count} items verplaatst naar Overig",
  "categories.confirmDelete": "{name} verwijderen?",
  "categories.confirmDeleteText":
    "Items in deze categorie gaan naar Overig. Dit kan niet ongedaan worden gemaakt.",
  "categories.editTitle": "{name} bewerken",
  "categories.resetName": "Laat leeg voor de standaardnaam.",
  "settings.title": "Instellingen",
  "settings.lead":
    "Waarden uit omgevingsvariabelen zijn vergrendeld. Geheimen zijn alleen-schrijven en worden nooit meer getoond.",
  "settings.household": "Huishouden",
  "settings.householdName": "Naam van het huishouden",
  "settings.retention": "Bewaartermijnen",
  "settings.retentionLead":
    "Opschonen draait dagelijks. Actieve items en niet-verzonden wijzigingen worden nooit verwijderd.",
  "settings.completedItemsDays": "Voltooide items bewaren (dagen)",
  "settings.activityDays": "Activiteit bewaren (dagen)",
  "settings.tombstoneDays":
    "Verwijdermarkeringen bewaren (dagen, minimaal {min})",
  "settings.oidc": "Eenmalige aanmelding (OIDC)",
  "settings.oidcLead":
    "OIDC wordt via omgevingsvariabelen ingesteld en is hier alleen-lezen.",
  "settings.oidcIssuer": "Uitgever",
  "settings.oidcClientId": "Client-ID",
  "settings.oidcClientSecret": "Clientgeheim",
  "settings.oidcButtonLabel": "Knoptekst",
  "settings.push": "Pushmeldingen",
  "settings.pushLead":
    "Gegevens voor Web Push en Expo-push. Bezorging volgt met de meldingenfunctie.",
  "settings.vapidPublicKey": "VAPID publieke sleutel",
  "settings.vapidPrivateKey": "VAPID privésleutel",
  "settings.vapidSubject": "VAPID-onderwerp (mailto: of URL)",
  "settings.expoAccessToken": "Expo-toegangstoken",
  "settings.locked": "Vergrendeld door omgevingsvariabele {env}",
  "settings.lockedBadge": "Vergrendeld",
  "settings.secretSet": "Ingesteld (verborgen)",
  "settings.secretUnset": "Niet ingesteld",
  "settings.secretReplace": "Voer een nieuwe waarde in om te vervangen",
  "settings.secretClear": "Wissen",
  "settings.notConfigured": "Niet ingesteld",
  "settings.saved": "Instellingen opgeslagen",
  "settings.tombstoneMin":
    "Verwijdermarkeringen moeten minstens {min} dagen bewaard blijven.",
  "settings.maintenance": "Onderhoud",
  "settings.clearRecents": "Geleerde recente items wissen",
  "settings.clearRecentsText":
    "Verwijdert de geleerde suggesties voor het hele huishouden. Items op lijsten en favorieten blijven bestaan.",
  "settings.confirmRecents": "Alle geleerde recente items wissen?",
  "settings.confirmRecentsText":
    "Items op lijsten en favorieten blijven. Suggesties beginnen opnieuw te leren.",
  "settings.recentsCleared": "{count} recente items gewist",
  "backup.title": "Back-up",
  "backup.lead":
    "Download een volledige JSON-back-up van je huishouden (lijsten, items, categorieën, leden zonder wachtwoorden, favorieten, recente items en activiteit). Wachtwoorden, sessies, uitnodigingen en pushregistraties zitten er nooit in. Een JSON-back-up vervangt geen databaseback-ups.",
  "backup.passphrase": "Wachtwoordzin (optioneel)",
  "backup.passphraseHint":
    "Versleutelt het bestand met AES-256-GCM. Zonder is de back-up leesbaar voor iedereen die het bestand krijgt; een verloren wachtwoordzin is niet te herstellen.",
  "backup.oidc": "Koppelingen met single sign-on opnemen",
  "backup.oidcWarning":
    "Let op: het bestand bevat subject-id's van de identiteitsprovider. Terugzetten is optioneel en expliciet, maar houd het bestand privé.",
  "backup.download": "Back-up downloaden",
  "backup.done": "Back-up gedownload",
  "backup.restoreNote":
    "Terugzetten doe je op een nieuwe server via de herstelopdracht in het installatiescherm, of met de restore-CLI (zie de beheerdershandleiding Operations in de documentatie).",
  "status.title": "Status",
  "status.lead": "Gezondheid, gegevens en onderhoudstaken.",
  "status.version": "Versie",
  "status.database": "Database",
  "status.dbOk": "Bereikbaar",
  "status.dbDown": "Onbereikbaar",
  "status.migrations": "Migraties",
  "status.migrationsValue": "{applied} toegepast, {pending} in afwachting",
  "status.oidc": "Eenmalige aanmelding",
  "status.webPush": "Web Push",
  "status.expoPush": "Expo-push",
  "status.configured": "Ingesteld",
  "status.notConfigured": "Niet ingesteld",
  "status.purged": "Synchronisatie-opschoonpunt",
  "status.counts": "Gegevens van het huishouden",
  "status.count.members": "Leden",
  "status.count.lists": "Lijsten",
  "status.count.activeItems": "Open items",
  "status.count.completedItems": "Voltooide items",
  "status.count.tombstones": "Verwijderde items in afwachting van opschonen",
  "status.count.activityEvents": "Activiteitsgebeurtenissen",
  "status.count.recents": "Geleerde recente items",
  "status.jobs": "Onderhoudstaken",
  "status.job.retention-cleanup": "Bewaartermijn opschonen",
  "status.job.auth-cleanup": "Aanmeldgegevens opschonen",
  "status.schedule": "Schema: {cron}",
  "status.lastRun": "Laatste run: {when}",
  "status.never": "nooit",
  "status.runNow": "Nu uitvoeren",
  "status.runDone": "Taak voltooid: {status}",
  "status.runs": "Recente taakuitvoeringen",
  "status.runsEmpty": "Nog geen taakuitvoeringen geregistreerd.",
  "status.run.job": "Taak",
  "status.run.trigger": "Oorzaak",
  "status.run.status": "Status",
  "status.run.started": "Gestart",
  "status.run.finished": "Klaar",
  "status.run.counts": "Aantallen",
  "status.run.running": "Bezig",
  "status.run.success": "Gelukt",
  "status.run.failed": "Mislukt",
  "status.trigger.manual": "Handmatig",
  "status.trigger.schedule": "Gepland",
};

export const dictionaries: Record<Locale, Record<MessageKey, string>> = {
  en,
  nl,
};

export type Translate = (
  key: MessageKey,
  params?: Record<string, string | number>,
) => string;

export function translate(
  locale: Locale,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const template = dictionaries[locale][key] ?? en[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    String(params[name] ?? `{${name}}`),
  );
}

const STORAGE_KEY = "opentrolley.admin.locale";

function initialLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "nl") return stored;
  } catch {
    /* storage unavailable */
  }
  return typeof navigator !== "undefined" &&
    navigator.language.toLowerCase().startsWith("nl")
    ? "nl"
    : "en";
}

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translate;
  formatDate: (iso: string) => string;
};

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(initial ?? initialLocale);
  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
    document.documentElement.lang = next;
  }, []);
  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale,
      t: (key, params) => translate(locale, key, params),
      formatDate: (iso) =>
        new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(iso)),
    }),
    [locale, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
}
