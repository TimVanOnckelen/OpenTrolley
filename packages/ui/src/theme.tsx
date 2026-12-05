import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "opentrolley.theme";

const isPreference = (v: unknown): v is ThemePreference =>
  v === "system" || v === "light" || v === "dark";

function readStored(key: string): ThemePreference {
  try {
    const v = window.localStorage.getItem(key);
    return isPreference(v) ? v : "system";
  } catch {
    return "system";
  }
}

function subscribeMedia(
  query: string,
  cb: (matches: boolean) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function")
    return () => {};
  const mql = window.matchMedia(query);
  const handler = (e: MediaQueryListEvent) => cb(e.matches);
  mql.addEventListener("change", handler);
  return () => mql.removeEventListener("change", handler);
}

function matchesNow(query: string): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(query).matches
  );
}

/** True when the user asked the OS/browser for reduced motion. Updates live. */
export function useReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => matchesNow(query));
  useEffect(() => subscribeMedia(query, setReduced), []);
  return reduced;
}

export interface ThemeContextValue {
  /** What the user chose: follow the system, or force light/dark. */
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  /** The theme actually applied. */
  resolved: ResolvedTheme;
  reducedMotion: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: ReactNode;
  /** localStorage key for the persisted preference. */
  storageKey?: string;
  defaultPreference?: ThemePreference;
}

export function ThemeProvider({
  children,
  storageKey = THEME_STORAGE_KEY,
  defaultPreference = "system",
}: ThemeProviderProps) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => {
    const stored = readStored(storageKey);
    return stored === "system" ? defaultPreference : stored;
  });
  const [systemDark, setSystemDark] = useState(() =>
    matchesNow("(prefers-color-scheme: dark)"),
  );
  const reducedMotion = useReducedMotion();

  useEffect(
    () => subscribeMedia("(prefers-color-scheme: dark)", setSystemDark),
    [],
  );

  const resolved: ResolvedTheme =
    preference === "system" ? (systemDark ? "dark" : "light") : preference;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", resolved);
    root.setAttribute("data-theme-preference", preference);
    root.setAttribute("data-reduced-motion", String(reducedMotion));
  }, [resolved, preference, reducedMotion]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      setPreferenceState(next);
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        // Storage may be unavailable (private mode); the preference then lasts for the session.
      }
    },
    [storageKey],
  );

  const value = useMemo(
    () => ({ preference, setPreference, resolved, reducedMotion }),
    [preference, setPreference, resolved, reducedMotion],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}
