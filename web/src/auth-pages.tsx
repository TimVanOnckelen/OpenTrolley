import { Button, ErrorState, Icon, Spinner, TextField } from "@opentrolley/ui";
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

export function SetupPage() {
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
