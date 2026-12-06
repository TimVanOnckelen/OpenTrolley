import { Button, ErrorState, Icon, Spinner } from "@opentrolley/ui";
import type { Role, User } from "@opentrolley/api-client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { ApiError, api, setCsrfToken, unwrap } from "./api.js";
import { useI18n } from "./i18n.js";

type SessionValue = { user: User; role: Role };
const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession outside SessionGate");
  return value;
}

export function isAdminRole(role: Role | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** Where unauthenticated visitors are sent: the main web app's sign-in page. */
export const LOGIN_PATH = "/login";

const defaultRedirect = (path: string): void => window.location.assign(path);

type State =
  | { status: "loading" }
  | { status: "ready"; user: User }
  | { status: "redirecting" }
  | { status: "error"; code: string };

/**
 * Resolves the cookie session. Unauthenticated -> redirect to the main app's
 * /login; signed in without admin rights -> forbidden state (the server
 * enforces this too; this only avoids showing broken pages).
 */
export function SessionGate({
  children,
  redirect = defaultRedirect,
}: {
  children: ReactNode;
  redirect?: (path: string) => void;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    unwrap(api.GET("/api/v1/auth/session"))
      .then((session) => {
        if (cancelled) return;
        setCsrfToken(session.csrfToken);
        setState({ status: "ready", user: session.user });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          setState({ status: "redirecting" });
          redirect(LOGIN_PATH);
          return;
        }
        setState({
          status: "error",
          code: error instanceof ApiError ? error.code : "error",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, redirect]);

  if (state.status === "loading" || state.status === "redirecting") {
    return <Spinner label={t("app.loading")} />;
  }
  if (state.status === "error") {
    return (
      <ErrorState
        icon={<Icon name="alert" size={40} />}
        title={t("app.error")}
        description={t("app.errorDetail", { code: state.code })}
        action={
          <Button onClick={() => setAttempt((n) => n + 1)}>
            {t("app.retry")}
          </Button>
        }
      />
    );
  }
  const role = state.user.role;
  if (!role || !isAdminRole(role)) {
    return (
      <main className="forbidden">
        <ErrorState
          icon={<Icon name="alert" size={40} />}
          title={t("forbidden.title")}
          description={t("forbidden.text")}
          action={
            <a className="ot-button ot-button--secondary" href="/">
              {t("forbidden.back")}
            </a>
          }
        />
      </main>
    );
  }
  return (
    <SessionContext.Provider value={{ user: state.user, role }}>
      {children}
    </SessionContext.Provider>
  );
}
