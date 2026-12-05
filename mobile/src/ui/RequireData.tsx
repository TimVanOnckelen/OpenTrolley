import { useRouter } from "expo-router";
import type { ReactNode } from "react";

import { useApp } from "../state/AppProvider";
import { StateView } from "./components";

/** Renders children only when a server is active and signed in; otherwise the matching prompt. */
export function RequireData({ children }: { children: ReactNode }) {
  const { t, activeProfile, signedIn } = useApp();
  const router = useRouter();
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
  if (!signedIn[activeProfile.id]) {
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
  return <>{children}</>;
}
