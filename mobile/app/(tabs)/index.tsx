import { useRouter } from "expo-router";

import { useApp } from "../../src/state/AppProvider";
import { StateView } from "../../src/ui/components";

/** Lists tab. Sync arrives in a later issue; this shows the correct state for each situation. */
export default function ListsScreen() {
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
  return (
    <StateView
      kind="empty"
      title={t("lists.empty.title")}
      body={t("lists.empty.body")}
    />
  );
}
