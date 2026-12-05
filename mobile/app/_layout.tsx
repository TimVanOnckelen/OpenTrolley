import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AppProvider, useApp } from "../src/state/AppProvider";
import { StateView } from "../src/ui/components";

function Shell() {
  const { ready, theme, t } = useApp();
  if (!ready) {
    return <StateView kind="loading" title={t("common.loading")} />;
  }
  return (
    <>
      <StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTintColor: theme.colors.text,
          contentStyle: { backgroundColor: theme.colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* Also the target of `opentrolley://server?url=...&name=...` deep links. */}
        <Stack.Screen
          name="server"
          options={{ title: t("server.add.title") }}
        />
        <Stack.Screen
          name="scan"
          options={{ title: t("server.scan.title"), presentation: "modal" }}
        />
        <Stack.Screen name="login" options={{ title: t("login.title") }} />
        <Stack.Screen
          name="sessions"
          options={{ title: t("sessions.title") }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <Shell />
      </AppProvider>
    </SafeAreaProvider>
  );
}
