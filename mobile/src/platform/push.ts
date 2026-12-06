import { randomUUID } from "expo-crypto";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { ProfileApi } from "../core/api";
import { createProfileStorage } from "../core/namespacing";
import type { ServerProfile } from "../core/profiles";
import {
  PushRegistrar,
  type PermissionState,
  type PushPlatform,
  type PushServerApi,
} from "../core/push";
import { kvStore } from "./storage";

const DEVICE_ID_KEY = "ot.push.deviceId";
export const ANDROID_CHANNEL_ID = "lists";

/**
 * EAS project id (extra.eas.projectId in app.config.js, set from EAS_PROJECT_ID).
 * Undefined in builds without an EAS project: push is then disabled with an
 * explanation instead of failing.
 */
export function easProjectId(): string | undefined {
  const fromExtra = (
    Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined
  )?.eas?.projectId;
  const fromEas = Constants.easConfig?.projectId;
  const id = (fromExtra ?? fromEas ?? "").trim();
  return id === "" ? undefined : id;
}

function toPermission(s: Notifications.NotificationPermissionsStatus) {
  const state: PermissionState = s.granted
    ? "granted"
    : s.canAskAgain
      ? "undetermined"
      : "denied";
  return state;
}

/** Install-scoped random id; not derived from hardware identifiers. */
async function deviceId(): Promise<string> {
  const existing = await kvStore.getItem(DEVICE_ID_KEY);
  if (existing) return existing;
  const id = `ot-${randomUUID()}`;
  await kvStore.setItem(DEVICE_ID_KEY, id);
  return id;
}

export const pushPlatform: PushPlatform = {
  isPhysicalDevice: Device.isDevice,
  os:
    Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "other",
  projectId: easProjectId(),
  async getPermission() {
    return toPermission(await Notifications.getPermissionsAsync());
  },
  async requestPermission() {
    const res = await Notifications.requestPermissionsAsync();
    return res.granted ? "granted" : "denied";
  },
  async getExpoPushToken(projectId) {
    await ensureAndroidChannel();
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  },
  getDeviceId: deviceId,
};

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: "Shopping lists",
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

/** Foreground notifications are shown as banners (never sound/badge). */
export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`http_${status}`);
  }
}

export function createPushServerApi(api: ProfileApi): PushServerApi {
  return {
    async register(input) {
      const res = await api.client.POST("/api/v1/push/expo/registrations", {
        body: input,
      });
      if (!res.response.ok || !res.data)
        throw new HttpError(res.response.status);
      return { id: res.data.id };
    },
    async unregister(id) {
      const res = await api.client.DELETE(
        "/api/v1/push/expo/registrations/{id}",
        { params: { path: { id } } },
      );
      // Already gone on the server is the desired end state.
      if (!res.response.ok && res.response.status !== 404)
        throw new HttpError(res.response.status);
    },
  };
}

export function createRegistrar(
  profile: ServerProfile,
  api: ProfileApi,
): PushRegistrar {
  return new PushRegistrar({
    profile,
    platform: pushPlatform,
    storage: createProfileStorage(kvStore, profile.id).push,
    api: createPushServerApi(api),
  });
}
