import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";

import { resolveNotificationTarget } from "../core/push";
import { useApp } from "../state/AppProvider";
import { configureNotificationHandler, ensureAndroidChannel } from "./push";

configureNotificationHandler();

/**
 * Headless component: keeps push registrations fresh and routes notification
 * taps. Mounted once inside the AppProvider.
 */
export function PushRuntime() {
  const app = useApp();
  const router = useRouter();
  const appRef = useRef(app);
  appRef.current = app;
  const handled = useRef(new Set<string>());

  // Re-register on start (and when sign-in state is known): token may have changed.
  const ready = app.ready;
  useEffect(() => {
    if (!ready) return;
    void ensureAndroidChannel().catch(() => undefined);
    void appRef.current.syncPush().catch(() => undefined);
  }, [ready]);

  // OS-level token rotation: fetch the new Expo token and re-register everywhere.
  useEffect(() => {
    const sub = Notifications.addPushTokenListener(() => {
      void appRef.current.syncPush().catch(() => undefined);
    });
    return () => sub.remove();
  }, []);

  // Taps while running, and the tap that cold-started the app.
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!ready || !last) return;
    if (last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER)
      return;
    const id = last.notification.request.identifier;
    if (handled.current.has(id)) return;
    handled.current.add(id);
    const a = appRef.current;
    const target = resolveNotificationTarget(
      last.notification.request.content.data,
      a.profiles,
      a.signedIn,
    );
    if (target.kind === "ignore") return;
    void (async () => {
      if (a.activeProfile?.id !== target.profileId)
        await a.switchProfile(target.profileId);
      if (a.signedIn[target.profileId] !== true) {
        router.push({
          pathname: "/login",
          params: { profileId: target.profileId },
        });
        return;
      }
      if (target.kind === "list")
        router.push({ pathname: "/list/[id]", params: { id: target.listId } });
      else router.navigate("/");
    })();
  }, [ready, last, router]);

  return null;
}
