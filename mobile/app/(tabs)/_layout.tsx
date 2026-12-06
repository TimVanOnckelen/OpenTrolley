import { Tabs } from "expo-router";
import { Text, type ColorValue } from "react-native";
import { MAX_FONT_SCALE } from "../../src/theme/fontScale";

import { useApp } from "../../src/state/AppProvider";

export default function TabsLayout() {
  const { theme, t } = useApp();
  const icon = (glyph: string) =>
    function TabIcon({ color }: { color: ColorValue }) {
      return (
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={{ color, fontSize: 20 }}
        >
          {glyph}
        </Text>
      );
    };
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTintColor: theme.colors.text,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
        },
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textMuted,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t("tabs.lists"), tabBarIcon: icon("☰") }}
      />
      <Tabs.Screen
        name="activity"
        options={{ title: t("tabs.activity"), tabBarIcon: icon("◔") }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: t("tabs.settings"), tabBarIcon: icon("⚙") }}
      />
    </Tabs>
  );
}
