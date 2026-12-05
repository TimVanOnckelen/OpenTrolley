import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { useApp } from "../src/state/AppProvider";
import {
  AppText,
  Button,
  Field,
  Notice,
  Screen,
  StateView,
} from "../src/ui/components";
import { describeError } from "../src/ui/errors";

export default function LoginScreen() {
  const { t, profiles, activeProfile, login } = useApp();
  const router = useRouter();
  const { profileId } = useLocalSearchParams<{ profileId?: string }>();
  const profile = profiles.find((p) => p.id === profileId) ?? activeProfile;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!profile) {
    return <StateView kind="error" title={t("error.profile.not_found")} />;
  }

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await login(profile.id, email.trim(), password);
      router.replace("/");
    } catch (e) {
      setError(describeError(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <AppText muted>{t("login.server", { name: profile.name })}</AppText>
      <Field
        label={t("login.email")}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        textContentType="username"
        autoComplete="email"
      />
      <Field
        label={t("login.password")}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        textContentType="password"
        autoComplete="current-password"
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      <Button
        label={t("login.submit")}
        onPress={() => void submit()}
        loading={busy}
        disabled={email.trim() === "" || password === ""}
      />
    </Screen>
  );
}
