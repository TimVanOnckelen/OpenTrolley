import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { useApp } from "../src/state/AppProvider";
import { normalizeServerUrl } from "../src/core/url";
import { Button, Field, Notice, Screen } from "../src/ui/components";
import { describeError, probeErrorKey, urlErrorKey } from "../src/ui/errors";

/**
 * Add-server screen. Also reached via `opentrolley://server?url=...&name=...`
 * deep links and from the QR scanner; those only prefill the form, the user
 * still confirms, and the URL goes through the same validation and probe.
 */
export default function AddServerScreen() {
  const { t, addProfile } = useApp();
  const router = useRouter();
  const params = useLocalSearchParams<{ url?: string; name?: string }>();
  const [url, setUrl] = useState(
    typeof params.url === "string" ? params.url : "",
  );
  const [name, setName] = useState(
    typeof params.name === "string" ? params.name : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [needsInsecureConfirm, setNeedsInsecureConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (insecureConfirmed: boolean) => {
    setError(null);
    const normalized = normalizeServerUrl(url);
    if (!normalized.ok) {
      setError(t(urlErrorKey(normalized.error)));
      return;
    }
    if (normalized.warnings.includes("insecure_local") && !insecureConfirmed) {
      setNeedsInsecureConfirm(true);
      return;
    }
    setNeedsInsecureConfirm(false);
    setBusy(true);
    try {
      const result = await addProfile({ url: normalized.url, name });
      if ("probe" in result) {
        setError(t(probeErrorKey(result.probe.error)));
        return;
      }
      router.replace(
        "/login?profileId=" + encodeURIComponent(result.profile.id),
      );
    } catch (e) {
      setError(describeError(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Field
        label={t("server.add.url")}
        placeholder={t("server.add.urlHint")}
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          setNeedsInsecureConfirm(false);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        textContentType="URL"
      />
      <Field
        label={t("server.add.name")}
        value={name}
        onChangeText={setName}
        maxLength={60}
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {needsInsecureConfirm ? (
        <>
          <Notice kind="warning">{t("server.add.insecureWarning")}</Notice>
          <Button
            label={t("server.add.insecureConfirm")}
            variant="danger"
            onPress={() => void submit(true)}
            loading={busy}
          />
        </>
      ) : (
        <Button
          label={busy ? t("server.add.checking") : t("server.add.check")}
          onPress={() => void submit(false)}
          loading={busy}
          disabled={url.trim() === ""}
        />
      )}
      <Button
        label={t("server.add.scan")}
        variant="secondary"
        onPress={() => router.push("/scan")}
      />
    </Screen>
  );
}
