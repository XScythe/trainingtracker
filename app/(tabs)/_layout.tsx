import { usePathname, useRouter } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import { useAppData } from "../../src/components/AppDataProvider";
import { LIVE_SESSION_ROUTE, liveSessionHref } from "../../src/components/liveSession";
import { Icon, type IconName } from "../../src/components/ui/Icon";
import { colors } from "../../src/theme";

/** A route in a navigator's state, with the state of the navigator it holds. */
type Route = { name: string; state?: { routes: Route[] } | undefined };

const tab = (title: string, icon: IconName, testID: string) => ({
  title,
  tabBarButtonTestID: testID,
  // Its own text, so that it is drawn in the style guide's type and pairs. Accent is kept for each screen's primary action.
  tabBarLabel: ({ focused }: { focused: boolean }) => (
    <Text className={`font-strong text-caption ${focused ? "text-text" : "text-text-muted"}`}>{title}</Text>
  ),
  tabBarIcon: ({ color }: { color: unknown }) => <Icon name={icon} color={String(color)} />,
});

/** @public Consumed by expo-router. The three tabs. While a Session is unfinished, Train opens on it. */
export default function TabsLayout() {
  const api = useAppData();
  const router = useRouter();
  const pathname = usePathname();
  // Read once, as the app opens on Train: from then on the tab press below brings the Session back, and Back leaves it.
  const [takeOver] = useState(() => (pathname === "/" ? api.getUnfinishedSession()?.id : undefined));
  const taken = useRef(false);
  useEffect(() => {
    if (takeOver === undefined || taken.current) return;
    taken.current = true;
    router.push(liveSessionHref(takeOver));
  }, [takeOver, router]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // The keyboard is drawn over the app, and each screen ends above it: the bar would leave a gap there.
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors["text-muted"],
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
      }}
    >
      <Tabs.Screen
        name="(train)"
        options={tab("Train", "dumbbell", "tab-train")}
        listeners={({ navigation }) => ({
          tabPress: (event) => {
            const unfinished = api.getUnfinishedSession();
            if (!unfinished) return;
            const tabs: Route[] = navigation.getState().routes;
            const open = tabs.find((t) => t.name === "(train)")?.state?.routes.some((r) => r.name === LIVE_SESSION_ROUTE) ?? false;
            // Coming from another tab, Train is as it was left, the Session in it.
            if (open && !navigation.isFocused()) return;
            event.preventDefault();
            if (open) router.dismissTo(liveSessionHref(unfinished.id));
            else router.push(liveSessionHref(unfinished.id));
          },
        })}
      />
      <Tabs.Screen name="(body)" options={tab("Body", "scale-bathroom", "tab-body")} />
      <Tabs.Screen name="(insights)" options={tab("Insights", "chart-bar", "tab-insights")} />
    </Tabs>
  );
}
