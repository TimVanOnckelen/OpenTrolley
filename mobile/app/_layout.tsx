import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { DataProvider } from "../src/data/DataProvider";
import { PushRuntime } from "../src/platform/PushRuntime";
import { AppProvider, useApp } from "../src/state/AppProvider";
import { StateView } from "../src/ui/components";
import { SnackbarProvider } from "../src/ui/Snackbar";

function Routes() {
  const { theme, t } = useApp();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTintColor: theme.colors.text,
        contentStyle: { backgroundColor: theme.colors.background },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      {/* Also the target of `opentrolley://server?url=...&name=...` deep links. */}
      <Stack.Screen name="server" options={{ title: t("server.add.title") }} />
      <Stack.Screen
        name="scan"
        options={{ title: t("server.scan.title"), presentation: "modal" }}
      />
      <Stack.Screen name="login" options={{ title: t("login.title") }} />
      <Stack.Screen name="sessions" options={{ title: t("sessions.title") }} />
      <Stack.Screen
        name="notifications"
        options={{ title: t("notif.title") }}
      />
      <Stack.Screen name="list/[id]/index" options={{ title: "" }} />
      <Stack.Screen
        name="list/[id]/shop"
        options={{ title: t("shop.title"), headerShown: false }}
      />
      <Stack.Screen
        name="list/[id]/activity"
        options={{ title: t("activity.listTitle") }}
      />
      <Stack.Screen
        name="list/[id]/categories"
        options={{ title: t("catorder.title") }}
      />
    </Stack>
  );
}

function Shell() {
  const { ready, theme, t, activeProfile } = useApp();
  if (!ready) {
    return <StateView kind="loading" title={t("common.loading")} />;
  }
  return (
    <>
      <StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
      {/* Always mounted (navigation state survives sign-in); the query cache is swapped per server. */}
      <DataProvider profileId={activeProfile?.id ?? null}>
        <PushRuntime />
        <Routes />
      </DataProvider>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <SnackbarProvider>
          <Shell />
        </SnackbarProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}
