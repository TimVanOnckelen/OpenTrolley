import { getLocales } from "expo-localization";
import { randomUUID } from "expo-crypto";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform, useColorScheme } from "react-native";

import {
  createProfileApi,
  createRefreshTransport,
  type ProfileApi,
} from "../core/api";
import { TokenManager, TokenStore } from "../core/auth";
import { probeServer, type ProbeResult } from "../core/health";
import {
  createTranslator,
  resolveLocale,
  type Locale,
  type Translator,
} from "../core/i18n";
import { createProfileStorage, type ProfileStorage } from "../core/namespacing";
import { ProfileStore, type ServerProfile } from "../core/profiles";
import { normalizeServerUrl } from "../core/url";
import { kvStore, secretStore } from "../platform/storage";
import { discardReplica, rememberSignedInUser } from "../platform/syncRuntime";
import {
  resolveTheme,
  type Theme,
  type ThemePreference,
} from "../theme/tokens";

const PREFS_KEY = "ot.prefs.v1";

interface Prefs {
  theme: ThemePreference;
  language: "system" | Locale;
}

interface AppContextValue {
  ready: boolean;
  theme: Theme;
  prefs: Prefs;
  /** Effective UI locale (preference or device). */
  locale: Locale;
  setPrefs(next: Partial<Prefs>): Promise<void>;
  t: Translator;
  profiles: readonly ServerProfile[];
  activeProfile: ServerProfile | undefined;
  /** Whether each profile currently holds a refresh token. */
  signedIn: Readonly<Record<string, boolean>>;
  /** Probes then stores a profile. Throws ProfileError; returns probe failure instead of adding. */
  addProfile(input: {
    url: string;
    name?: string;
  }): Promise<
    { profile: ServerProfile } | { probe: Extract<ProbeResult, { ok: false }> }
  >;
  renameProfile(id: string, name: string): Promise<void>;
  switchProfile(id: string): Promise<void>;
  removeProfile(id: string): Promise<void>;
  api(profileId: string): ProfileApi;
  /** Token manager of a profile (used by the sync engine to renew access tokens). */
  tokens(profileId: string): TokenManager;
  storage(profileId: string): ProfileStorage;
  login(profileId: string, email: string, password: string): Promise<void>;
  logout(profileId: string): Promise<void>;
  /** Called when a session was revoked from the sessions screen for this device. */
  markSignedOut(profileId: string): Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <AppProvider>");
  return ctx;
}

interface ProfileRuntime {
  tokens: TokenManager;
  api: ProfileApi;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const store = useMemo(
    () =>
      new ProfileStore({
        kv: kvStore,
        secrets: secretStore,
        newId: () => randomUUID(),
      }),
    [],
  );
  const runtimes = useRef(new Map<string, ProfileRuntime>());
  const [ready, setReady] = useState(false);
  const [, bump] = useState(0);
  const [signedIn, setSignedIn] = useState<Record<string, boolean>>({});
  const [prefs, setPrefsState] = useState<Prefs>({
    theme: "system",
    language: "system",
  });
  const systemScheme = useColorScheme();

  const refresh = useCallback(() => bump((n) => n + 1), []);

  const runtimeFor = useCallback((profile: ServerProfile): ProfileRuntime => {
    let rt = runtimes.current.get(profile.id);
    if (!rt) {
      const tokens: TokenManager = new TokenManager({
        store: new TokenStore(secretStore, profile.id),
        transport: createRefreshTransport(profile.url),
        onSignedOut: () => setSignedIn((s) => ({ ...s, [profile.id]: false })),
      });
      rt = { tokens, api: createProfileApi(profile.url, tokens) };
      runtimes.current.set(profile.id, rt);
    }
    return rt;
  }, []);

  useEffect(() => {
    void (async () => {
      await store.load();
      const raw = await kvStore.getItem(PREFS_KEY);
      if (raw) {
        try {
          setPrefsState((p) => ({
            ...p,
            ...(JSON.parse(raw) as Partial<Prefs>),
          }));
        } catch {
          /* ignore corrupt prefs */
        }
      }
      const states: Record<string, boolean> = {};
      for (const p of store.list()) {
        states[p.id] = await runtimeFor(p).tokens.isSignedIn();
      }
      setSignedIn(states);
      setReady(true);
    })();
  }, [store, runtimeFor]);

  const locale: Locale =
    prefs.language === "system"
      ? resolveLocale(getLocales()[0]?.languageTag)
      : prefs.language;
  const t = useMemo(() => createTranslator(locale), [locale]);
  const theme = resolveTheme(
    prefs.theme,
    systemScheme === "dark" ? "dark" : "light",
  );

  const value: AppContextValue = {
    ready,
    theme,
    prefs,
    locale,
    t,
    async setPrefs(next) {
      const merged = { ...prefs, ...next };
      setPrefsState(merged);
      await kvStore.setItem(PREFS_KEY, JSON.stringify(merged));
    },
    profiles: ready ? store.list() : [],
    activeProfile: ready ? store.getActive() : undefined,
    signedIn,
    async addProfile(input) {
      const normalized = normalizeServerUrl(input.url);
      if (normalized.ok) {
        const probe = await probeServer(normalized.url);
        if (!probe.ok) return { probe };
      }
      const profile = await store.add(input); // throws ProfileError on invalid/duplicate
      setSignedIn((s) => ({ ...s, [profile.id]: false }));
      refresh();
      return { profile };
    },
    async renameProfile(id, name) {
      await store.rename(id, name);
      refresh();
    },
    async switchProfile(id) {
      await store.setActive(id);
      refresh();
    },
    async removeProfile(id) {
      const rt = runtimes.current.get(id);
      // Close the sync session and delete the local replica (the UI warned about unsynced work).
      await discardReplica(id);
      // Best-effort server-side logout so the session does not linger remotely.
      if (rt && (await rt.tokens.isSignedIn()))
        await rt.api.logout().catch(() => undefined);
      // Bump the token epoch so no in-flight refresh can write secrets after the wipe.
      await rt?.tokens.signOutLocal();
      runtimes.current.delete(id);
      await store.remove(id); // wipes secrets + namespaced data
      setSignedIn((s) => {
        const next = { ...s };
        delete next[id];
        return next;
      });
      refresh();
    },
    api(profileId) {
      const profile = store.get(profileId);
      if (!profile) throw new Error("Unknown profile");
      return runtimeFor(profile).api;
    },
    tokens(profileId) {
      const profile = store.get(profileId);
      if (!profile) throw new Error("Unknown profile");
      return runtimeFor(profile).tokens;
    },
    storage: (profileId) => createProfileStorage(kvStore, profileId),
    async login(profileId, email, password) {
      const profile = store.get(profileId);
      if (!profile) throw new Error("Unknown profile");
      const auth = await runtimeFor(profile).api.login(
        email,
        password,
        `OpenTrolley (${Platform.OS})`,
      );
      // Before the signed-in flag flips: the sync engine checks the user before pushing.
      await rememberSignedInUser(profileId, auth.user.id);
      setSignedIn((s) => ({ ...s, [profileId]: true }));
    },
    async logout(profileId) {
      const profile = store.get(profileId);
      if (!profile) return;
      // Signing out removes the local replica; callers confirm unsynced changes first.
      await discardReplica(profileId);
      await runtimeFor(profile).api.logout();
      setSignedIn((s) => ({ ...s, [profileId]: false }));
    },
    async markSignedOut(profileId) {
      const profile = store.get(profileId);
      if (!profile) return;
      await runtimeFor(profile).tokens.signOutLocal();
    },
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
