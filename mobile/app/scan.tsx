import { CameraView, useCameraPermissions } from "expo-camera";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";

import { parseSetupQr } from "../src/core/qr";
import { useApp } from "../src/state/AppProvider";
import { AppText, Notice, StateView } from "../src/ui/components";
import { qrErrorKey } from "../src/ui/errors";

export default function ScanScreen() {
  const { t, theme } = useApp();
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [error, setError] = useState<string | null>(null);
  const handled = useRef(false);

  if (!permission)
    return <StateView kind="loading" title={t("common.loading")} />;
  if (!permission.granted) {
    return (
      <StateView
        kind="empty"
        title={t("server.scan.permission")}
        actionLabel={t("server.scan.grant")}
        onAction={() => void requestPermission()}
      />
    );
  }

  const onScanned = ({ data }: { data: string }) => {
    if (handled.current) return;
    const parsed = parseSetupQr(data);
    if (!parsed.ok) {
      setError(t(qrErrorKey(parsed.error)));
      return;
    }
    handled.current = true;
    router.replace({
      pathname: "/server",
      params: {
        url: parsed.url,
        ...(parsed.name ? { name: parsed.name } : {}),
      },
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={onScanned}
        accessibilityLabel={t("server.scan.title")}
      />
      <View style={{ padding: theme.spacing.md, gap: theme.spacing.sm }}>
        <AppText>{t("server.scan.hint")}</AppText>
        {error ? <Notice kind="error">{error}</Notice> : null}
      </View>
    </View>
  );
}
