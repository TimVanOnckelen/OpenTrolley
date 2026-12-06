import type { components } from "@opentrolley/api-client";
import {
  Button,
  Checkbox,
  ErrorState,
  Icon,
  Spinner,
  TextField,
} from "@opentrolley/ui";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { useSession } from "./auth/AuthProvider.js";
import { api, errorCode, setCsrfToken } from "./api/client.js";
import { useI18n, type MessageKey } from "./i18n/index.js";

export function AuthCard({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <main className="auth">
      <div className="auth__card">
        <p className="auth__brand">
          <Icon name="cart" /> {t("app.name")}
        </p>
        <h1>{title}</h1>
        {intro ? <p>{intro}</p> : null}
        {children}
      </div>
    </main>
  );
}

const KNOWN_ERRORS = new Set([
  "invalid_credentials",
  "local_login_disabled",
  "setup_already_completed",
  "validation_error",
  "invitation_invalid",
  "email_taken",
  "recovery_invalid",
  "rate_limited",
  "network_error",
  "password_mismatch",
  "account_disabled",
  "oidc_invite_required",
  "oidc_email_in_use",
  "oidc_email_missing",
  "oidc_email_unverified",
  "oidc_state_invalid",
  "oidc_provider_error",
  "oidc_exchange_failed",
  "oidc_provider_unavailable",
  "restore_requires_fresh_server",
  "backup_invalid",
  "backup_checksum_mismatch",
  "backup_version_unsupported",
  "backup_schema_newer",
  "backup_encrypted",
  "backup_decrypt_failed",
  "payload_too_large",
]);

/** Translates a stable API/redirect error code into a user-facing message. */
function useErrorText() {
  const { t } = useI18n();
  return (code: string): string =>
    KNOWN_ERRORS.has(code)
      ? t(`error.${code}` as MessageKey)
      : t("error.generic");
}

function ErrorLine({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="ot-field__error">
      {message}
    </p>
  ) : null;
}

/** On a fresh server there is no account to sign in with: send the visitor to first-run setup. */
function useRedirectToSetupWhenRequired() {
  const navigate = useNavigate();
  useEffect(() => {
    let live = true;
    api()
      .GET("/api/v1/setup/status")
      .then(({ data }) => {
        if (live && data?.setupRequired)
          void navigate("/setup", { replace: true });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [navigate]);
}

function useProviders() {
  const [providers, setProviders] = useState<{
    localLoginEnabled: boolean;
    oidc: { enabled: boolean; buttonLabel: string | null };
  }>({
    localLoginEnabled: true,
    oidc: { enabled: false, buttonLabel: null },
  });
  useEffect(() => {
    let live = true;
    api()
      .GET("/api/v1/auth/providers")
      .then(({ data }) => {
        if (live && data) setProviders(data);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return providers;
}

async function startOidc(
  inviteToken?: string,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const { data, error } = await api().POST("/api/v1/auth/oidc/start", {
    body: inviteToken ? { inviteToken } : {},
  });
  if (!data) return { ok: false, code: errorCode(error) };
  window.location.assign(data.authorizationUrl);
  return { ok: true };
}

/** Blob.text() with a FileReader fallback for older engines. */
function readText(file: Blob): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Mirrors the default BACKUP_MAX_BYTES (128 MiB); the server stays authoritative (413). */
const RESTORE_MAX_BYTES = 128 * 1024 * 1024;

type RestoreSummary = components["schemas"]["RestoreSummary"];

/** Restore a household from a backup file onto a fresh server: dry run first, then restore. */
function RestoreForm({ onBack }: { onBack: () => void }) {
  const { t, formatDate } = useI18n();
  const errorText = useErrorText();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<RestoreSummary | null>(null);
  // Held only between "check" and "restore"; cleared on edit, success and unmount.
  const request = useRef<{
    backup: components["schemas"]["BackupFile"];
    passphrase?: string;
    ownerPassword: string;
    restoreOidcLinks: boolean;
  } | null>(null);

  useEffect(
    () => () => {
      request.current = null;
    },
    [],
  );

  async function send(dryRun: boolean): Promise<RestoreSummary | null> {
    const body = request.current;
    if (!body) return null;
    const {
      data,
      error: failure,
      response,
    } = await api().POST("/api/v1/setup/restore", {
      body: { ...body, dryRun },
    });
    if (!data) {
      setError(
        errorText(
          response.status === 413 ? "payload_too_large" : errorCode(failure),
        ),
      );
      return null;
    }
    return data;
  }

  async function onCheck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = event.currentTarget.elements.namedItem("file");
    const file = input instanceof HTMLInputElement ? input.files?.[0] : null;
    const password = String(form.get("ownerPassword"));
    setError(null);
    if (password !== String(form.get("ownerPasswordConfirm"))) {
      setError(errorText("password_mismatch"));
      return;
    }
    if (password.length < 10) {
      setError(errorText("validation_error"));
      return;
    }
    if (!file || file.size === 0) {
      setError(errorText("backup_invalid"));
      return;
    }
    if (file.size > RESTORE_MAX_BYTES) {
      setError(errorText("payload_too_large"));
      return;
    }
    setBusy(true);
    try {
      let backup: components["schemas"]["BackupFile"];
      try {
        backup = JSON.parse(await readText(file)) as typeof backup;
      } catch {
        setError(t("restore.unreadable"));
        return;
      }
      const passphrase = String(form.get("passphrase") ?? "");
      request.current = {
        backup,
        ...(passphrase ? { passphrase } : {}),
        ownerPassword: password,
        restoreOidcLinks: form.get("restoreOidcLinks") === "on",
      };
      setSummary(await send(true));
    } catch {
      setError(errorText("network_error"));
    } finally {
      setBusy(false);
    }
  }

  async function onRestore() {
    setBusy(true);
    setError(null);
    try {
      const result = await send(false);
      if (result) {
        request.current = null;
        navigate("/login");
      }
    } catch {
      setError(errorText("network_error"));
    } finally {
      setBusy(false);
    }
  }

  if (summary) {
    return (
      <AuthCard title={t("restore.title")}>
        <div className="stack">
          <h2>{t("restore.summaryTitle")}</h2>
          <p>
            {t("restore.summaryHousehold", { name: summary.household.name })}
          </p>
          <p>
            {t("restore.summaryMeta", {
              date: formatDate(new Date(summary.backup.createdAt)),
              version: summary.backup.appVersion,
            })}
          </p>
          <ul>
            {Object.entries(summary.counts).map(([name, count]) => (
              <li key={name}>{t("restore.summaryCount", { name, count })}</li>
            ))}
          </ul>
          {summary.warnings.length > 0 ? (
            <>
              <h3>{t("restore.warnings")}</h3>
              <ul>
                {summary.warnings.map((w) => (
                  <li key={w}>{restoreWarning(w, t)}</li>
                ))}
              </ul>
            </>
          ) : null}
          <p>{t("restore.note")}</p>
          <ErrorLine message={error} />
          <Button
            onClick={() => void onRestore()}
            loading={busy}
            loadingLabel={t("common.loading")}
          >
            {t("restore.confirm")}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              request.current = null;
              setSummary(null);
              setError(null);
            }}
          >
            {t("restore.editAgain")}
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t("restore.title")} intro={t("restore.intro")}>
      <form className="stack" onSubmit={onCheck}>
        <TextField
          label={t("restore.file")}
          name="file"
          type="file"
          accept=".json,application/json"
          // Emptiness is checked in onCheck (shows a translated message).
        />
        <TextField
          label={t("restore.passphrase")}
          name="passphrase"
          type="password"
          autoComplete="off"
          hint={t("restore.passphraseHint")}
        />
        <TextField
          label={t("restore.ownerPassword")}
          name="ownerPassword"
          type="password"
          autoComplete="new-password"
          hint={t("restore.ownerPasswordHint")}
          required
        />
        <TextField
          label={t("restore.ownerPasswordConfirm")}
          name="ownerPasswordConfirm"
          type="password"
          autoComplete="new-password"
          required
        />
        <Checkbox label={t("restore.oidc")} name="restoreOidcLinks" />
        <p className="ot-field__hint">{t("restore.oidcHint")}</p>
        <p>{t("restore.note")}</p>
        <ErrorLine message={error} />
        <Button type="submit" loading={busy} loadingLabel={t("common.loading")}>
          {t("restore.check")}
        </Button>
        <Button variant="secondary" onClick={onBack}>
          {t("restore.back")}
        </Button>
      </form>
    </AuthCard>
  );
}

export function SetupPage() {
  const [restoring, setRestoring] = useState(false);
  if (restoring) return <RestoreForm onBack={() => setRestoring(false)} />;
  return <SetupForm onRestore={() => setRestoring(true)} />;
}

function SetupForm({ onRestore }: { onRestore: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const navigate = useNavigate();
  const { refresh } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { data, error: failure } = await api().POST("/api/v1/setup", {
        body: {
          displayName: String(form.get("name")),
          householdName: String(form.get("household")),
          email: String(form.get("email")),
          password: String(form.get("password")),
        },
      });
      if (!data) {
        setError(errorText(errorCode(failure)));
        return;
      }
      setCsrfToken(data.csrfToken);
      await refresh();
      navigate("/lists");
    } catch {
      setError(errorText("network_error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title={t("setup.title")} intro={t("setup.intro")}>
      <form className="stack" onSubmit={onSubmit}>
        <TextField
          label={t("setup.name")}
          name="name"
          autoComplete="name"
          required
        />
        <TextField label={t("setup.household")} name="household" required />
        <TextField
          label={t("login.email")}
          name="email"
          type="email"
          autoComplete="email"
          required
        />
        <TextField
          label={t("login.password")}
          name="password"
          type="password"
          autoComplete="new-password"
          hint={t("password.hint")}
          required
        />
        <ErrorLine message={error} />
        <Button type="submit" loading={busy} loadingLabel={t("common.loading")}>
          {t("setup.submit")}
        </Button>
        <Button variant="secondary" onClick={onRestore}>
          {t("restore.link")}
        </Button>
      </form>
    </AuthCard>
  );
}

export function LoginPage() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const navigate = useNavigate();
  const { refresh } = useSession();
  const [search] = useSearchParams();
  const providers = useProviders();
  useRedirectToSetupWhenRequired();
  const redirectError = search.get("error");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    redirectError ? errorText(redirectError) : null,
  );

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { data, error: failure } = await api().POST("/api/v1/auth/login", {
        body: {
          email: String(form.get("email")),
          password: String(form.get("password")),
        },
      });
      if (!data) {
        setError(errorText(errorCode(failure)));
        return;
      }
      setCsrfToken(data.csrfToken);
      await refresh();
      navigate("/lists");
    } catch {
      setError(errorText("network_error"));
    } finally {
      setBusy(false);
    }
  }

  async function onOidc() {
    setBusy(true);
    setError(null);
    const result = await startOidc().catch(() => ({
      ok: false as const,
      code: "network_error",
    }));
    if (!result.ok) {
      setError(errorText(result.code));
      setBusy(false);
    }
  }

  return (
    <AuthCard title={t("login.title")} intro={t("login.intro")}>
      <div className="stack">
        {providers.localLoginEnabled ? (
          <form className="stack" onSubmit={onSubmit}>
            <TextField
              label={t("login.email")}
              name="email"
              type="email"
              autoComplete="email"
              required
            />
            <TextField
              label={t("login.password")}
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
            <ErrorLine message={error} />
            <Button
              type="submit"
              loading={busy}
              loadingLabel={t("common.loading")}
            >
              {t("login.submit")}
            </Button>
          </form>
        ) : (
          <ErrorLine message={error} />
        )}
        {providers.oidc.enabled ? (
          <Button variant="secondary" onClick={onOidc} disabled={busy}>
            {providers.oidc.buttonLabel ?? t("login.sso")}
          </Button>
        ) : null}
      </div>
    </AuthCard>
  );
}

type Preview = {
  householdName: string;
  role: string;
  localLoginEnabled: boolean;
  oidcEnabled: boolean;
  oidcButtonLabel: string | null;
};

/**
 * Reads the secret path token once and strips it from the address bar and
 * history entry so it does not linger in history, screenshots or shared URLs.
 */
function useOneShotToken(stripTo: string): string {
  const { token = "" } = useParams();
  const kept = useRef(token);
  if (!kept.current && token) kept.current = token;
  useEffect(() => {
    if (kept.current && typeof window !== "undefined") {
      window.history.replaceState(window.history.state, "", stripTo);
    }
  }, [stripTo]);
  return kept.current;
}

export function InvitePage() {
  const token = useOneShotToken("/invite");
  const { t } = useI18n();
  const errorText = useErrorText();
  const navigate = useNavigate();
  const { refresh } = useSession();
  const [preview, setPreview] = useState<Preview | "loading" | "invalid">(
    "loading",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api()
      .POST("/api/v1/invitations/preview", { body: { token } })
      .then(({ data }) => {
        if (live) setPreview(data ?? "invalid");
      })
      .catch(() => live && setPreview("invalid"));
    return () => {
      live = false;
    };
  }, [token]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { data, error: failure } = await api().POST(
        "/api/v1/invitations/redeem",
        {
          body: {
            token,
            displayName: String(form.get("name")),
            email: String(form.get("email")),
            password: String(form.get("password")),
          },
        },
      );
      if (!data) {
        setError(errorText(errorCode(failure)));
        return;
      }
      setCsrfToken(data.csrfToken);
      await refresh();
      navigate("/lists");
    } catch {
      setError(errorText("network_error"));
    } finally {
      setBusy(false);
    }
  }

  async function onOidc() {
    setBusy(true);
    setError(null);
    const result = await startOidc(token).catch(() => ({
      ok: false as const,
      code: "network_error",
    }));
    if (!result.ok) {
      setError(errorText(result.code));
      setBusy(false);
    }
  }

  if (preview === "loading") {
    return (
      <AuthCard title={t("invite.title")}>
        <Spinner label={t("common.loading")} />
      </AuthCard>
    );
  }
  if (preview === "invalid") {
    return (
      <AuthCard title={t("invite.title")}>
        <ErrorState
          icon={<Icon name="alert" size={40} />}
          title={t("invite.invalidTitle")}
          description={t("invite.invalidText")}
          action={
            <Link to="/login" className="ot-button ot-button--secondary">
              {t("login.submit")}
            </Link>
          }
        />
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title={t("invite.title")}
      intro={t("invite.intro", { household: preview.householdName })}
    >
      <div className="stack">
        {preview.localLoginEnabled ? (
          <form className="stack" onSubmit={onSubmit}>
            <TextField
              label={t("setup.name")}
              name="name"
              autoComplete="name"
              required
            />
            <TextField
              label={t("login.email")}
              name="email"
              type="email"
              autoComplete="email"
              required
            />
            <TextField
              label={t("login.password")}
              name="password"
              type="password"
              autoComplete="new-password"
              hint={t("password.hint")}
              required
            />
            <ErrorLine message={error} />
            <Button
              type="submit"
              loading={busy}
              loadingLabel={t("common.loading")}
            >
              {t("invite.submit")}
            </Button>
          </form>
        ) : (
          <ErrorLine message={error} />
        )}
        {preview.oidcEnabled ? (
          <Button variant="secondary" onClick={onOidc} disabled={busy}>
            {preview.oidcButtonLabel ?? t("login.sso")}
          </Button>
        ) : null}
      </div>
    </AuthCard>
  );
}

export function RecoverPage() {
  const token = useOneShotToken("/recover");
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    if (password !== String(form.get("confirm"))) {
      setError(errorText("password_mismatch"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { response, error: failure } = await api().POST(
        "/api/v1/recovery/redeem",
        { body: { token, password } },
      );
      if (response.ok) setDone(true);
      else setError(errorText(errorCode(failure)));
    } catch {
      setError(errorText("network_error"));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthCard title={t("recover.doneTitle")} intro={t("recover.doneText")}>
        <Link to="/login" className="ot-button ot-button--primary">
          {t("login.submit")}
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("recover.title")} intro={t("recover.intro")}>
      <form className="stack" onSubmit={onSubmit}>
        <TextField
          label={t("recover.newPassword")}
          name="password"
          type="password"
          autoComplete="new-password"
          hint={t("password.hint")}
          required
        />
        <TextField
          label={t("recover.confirm")}
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
        />
        <ErrorLine message={error} />
        <Button type="submit" loading={busy} loadingLabel={t("common.loading")}>
          {t("recover.submit")}
        </Button>
      </form>
    </AuthCard>
  );
}

/**
 * The server sends restore warnings as English sentences. Map the known ones
 * to localized messages; unknown text is shown as received.
 */
export function restoreWarning(
  warning: string,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
): string {
  if (warning.startsWith("OIDC identity links")) {
    return t("restore.warning.oidc");
  }
  if (warning.startsWith("Sessions, push registrations")) {
    return t("restore.warning.sessions");
  }
  const accounts = /^(\d+) other account\(s\) were restored/.exec(warning);
  if (accounts) {
    return t("restore.warning.accounts", { count: Number(accounts[1]) });
  }
  const setting = /^Setting "(.+)" was skipped\.$/.exec(warning);
  if (setting) return t("restore.warning.setting", { key: setting[1] ?? "" });
  return warning;
}
