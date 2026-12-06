import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useSyncSession } from "../data/DataProvider";
import { useApp } from "../state/AppProvider";
import { StateView } from "./components";
import { SyncBanner } from "./SyncBanner";

/** Renders children only when a server is active and signed in; otherwise the matching prompt. */
export function RequireData({
  children,
  topInset,
}: {
  children: ReactNode;
  /** The screen has no navigation header (full-screen), so the banner clears the status bar. */
  topInset?: boolean;
}) {
  const { t, activeProfile, signedIn } = useApp();
  const router = useRouter();
  const { session, resolving } = useSyncSession();
  if (!activeProfile) {
    return (
      <StateView
        kind="empty"
        title={t("lists.noServer.title")}
        body={t("lists.noServer.body")}
        actionLabel={t("settings.servers.add")}
        onAction={() => router.push("/server")}
      />
    );
  }
  // Signed out but a local replica exists: keep showing it, read-only, with a banner.
  if (!signedIn[activeProfile.id] && !session && !resolving) {
    return (
      <StateView
        kind="empty"
        title={t("lists.signedOut.title")}
        body={activeProfile.name}
        actionLabel={t("settings.signIn")}
        onAction={() =>
          router.push({
            pathname: "/login",
            params: { profileId: activeProfile.id },
          })
        }
      />
    );
  }
  if (!session) {
    return <StateView kind="loading" title={t("common.loading")} />;
  }
  return (
    <View style={{ flex: 1 }}>
      <SyncBanner topInset={topInset} />
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}
