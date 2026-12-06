import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";

import { pluralKey, type Locale } from "../../src/core/i18n";
import type { ServerProfile } from "../../src/core/profiles";
import { syncManager, unsyncedCount } from "../../src/platform/syncRuntime";
import { useApp } from "../../src/state/AppProvider";
import type { ThemePreference } from "../../src/theme/tokens";
import {
  AppText,
  Button,
  Card,
  Field,
  Notice,
  Screen,
} from "../../src/ui/components";
import { describeError } from "../../src/ui/errors";

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const { theme } = useApp();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText bold>{label}</AppText>
      <View
        style={{
          flexDirection: "row",
          gap: theme.spacing.sm,
          flexWrap: "wrap",
        }}
      >
        {options.map((o) => (
          <View
            key={o.value}
            accessibilityState={{ selected: o.value === value }}
          >
            <Button
              label={o.value === value ? `✓ ${o.label}` : o.label}
              variant={o.value === value ? "primary" : "secondary"}
              onPress={() => onChange(o.value)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

function ServerCard({ profile }: { profile: ServerProfile }) {
  const app = useApp();
  const { t } = app;
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(profile.name);
  const [error, setError] = useState<string | null>(null);
  const isActive = app.activeProfile?.id === profile.id;
  const isSignedIn = app.signedIn[profile.id] === true;

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(describeError(t, e));
    }
  };

  /**
   * Signing out or removing a server deletes the local replica, including changes that have not
   * reached the server. Warn first and offer to sync, or to discard on purpose.
   */
  const guardUnsynced = async (proceed: () => Promise<void>) => {
    const count = await unsyncedCount(profile.id);
    if (count === 0) return proceed();
    const session = syncManager.active;
    const canSync =
      isSignedIn && session !== null && session.profileId === profile.id;
    Alert.alert(
      t("sync.unsynced.title"),
      t(pluralKey(app.locale, "sync.unsynced.body", count), { count }),
      [
        { text: t("common.cancel"), style: "cancel" },
        ...(canSync
          ? [
              {
                text: t("sync.unsynced.syncFirst"),
                onPress: () =>
                  void run(async () => {
                    const left = await session.engine.syncAndCount();
                    if (left === 0) return proceed();
                    setError(
                      t(
                        pluralKey(
                          app.locale,
                          "sync.unsynced.stillWaiting",
                          left,
                        ),
                        { count: left },
                      ),
                    );
                  }),
              },
            ]
          : []),
        {
          text: t("sync.unsynced.discard"),
          style: "destructive" as const,
          onPress: () => void run(proceed),
        },
      ],
    );
  };

  const confirmRemove = () =>
    Alert.alert(
      t("settings.servers.remove"),
      t("settings.servers.removeConfirm", { name: profile.name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.remove"),
          style: "destructive",
          onPress: () =>
            void run(() => guardUnsynced(() => app.removeProfile(profile.id))),
        },
      ],
    );

  return (
    <Card>
      <AppText bold>
        {profile.name}
        {isActive ? `  (${t("settings.servers.active")})` : ""}
      </AppText>
      <AppText muted size={14}>
        {profile.url}
      </AppText>
      {profile.insecure ? (
        <Notice kind="warning">{t("settings.servers.insecure")}</Notice>
      ) : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      {renaming ? (
        <>
          <Field
            label={t("server.add.name")}
            value={name}
            onChangeText={setName}
          />
          <Button
            label={t("common.save")}
            onPress={() =>
              void run(async () => {
                await app.renameProfile(profile.id, name);
                setRenaming(false);
              })
            }
          />
        </>
      ) : null}
      {!isActive ? (
        <Button
          label={t("settings.servers.switch")}
          variant="secondary"
          onPress={() => void run(() => app.switchProfile(profile.id))}
        />
      ) : null}
      {isSignedIn ? (
        <>
          <Button
            label={t("settings.sessions")}
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: "/sessions",
                params: { profileId: profile.id },
              })
            }
          />
          <Button
            label={t("settings.notifications")}
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: "/notifications",
                params: { profileId: profile.id },
              })
            }
          />
          <Button
            label={t("settings.signOut")}
            variant="secondary"
            onPress={() =>
              void run(() => guardUnsynced(() => app.logout(profile.id)))
            }
          />
        </>
      ) : (
        <Button
          label={t("settings.signIn")}
          onPress={() =>
            router.push({
              pathname: "/login",
              params: { profileId: profile.id },
            })
          }
        />
      )}
      <Button
        label={t("settings.servers.rename")}
        variant="secondary"
        onPress={() => setRenaming((r) => !r)}
      />
      <Button
        label={t("settings.servers.remove")}
        variant="danger"
        onPress={confirmRemove}
      />
    </Card>
  );
}

export default function SettingsScreen() {
  const { t, profiles, prefs, setPrefs } = useApp();
  const router = useRouter();
  return (
    <Screen>
      <AppText bold size={20}>
        {t("settings.servers")}
      </AppText>
      {profiles.map((p) => (
        <ServerCard key={p.id} profile={p} />
      ))}
      <Button
        label={t("settings.servers.add")}
        onPress={() => router.push("/server")}
      />

      <Choice<ThemePreference>
        label={t("settings.theme")}
        value={prefs.theme}
        onChange={(v) => void setPrefs({ theme: v })}
        options={[
          { value: "system", label: t("settings.theme.system") },
          { value: "light", label: t("settings.theme.light") },
          { value: "dark", label: t("settings.theme.dark") },
        ]}
      />
      <Choice<"system" | Locale>
        label={t("settings.language")}
        value={prefs.language}
        onChange={(v) => void setPrefs({ language: v })}
        options={[
          { value: "system", label: t("settings.language.system") },
          { value: "en", label: "English" },
          { value: "nl", label: "Nederlands" },
        ]}
      />
    </Screen>
  );
}
