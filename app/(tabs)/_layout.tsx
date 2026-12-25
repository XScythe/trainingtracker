import { usePathname, useRouter, useSegments } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../../src/components/AppDataProvider";
import { LIVE_SESSION_ROUTE, liveSessionHref } from "../../src/components/liveSession";
import { Icon, type IconName } from "../../src/components/ui/Icon";
import { colors } from "../../src/theme";

/** A route in a navigator's state, with the state of the navigator it holds. */
type Route = { name: string; state?: { routes: Route[] } | undefined };

/** The bar above the system's own, in dp: an icon in its pill, then its label. */
const TAB_BAR_HEIGHT = 72;

const tab = (title: string, icon: IconName, testID: string) => ({
  title,
  tabBarButtonTestID: testID,
  // Its own text, so that it is drawn in the style guide's type and pairs. Accent is kept for each screen's primary action.
  tabBarLabel: ({ focused }: { focused: boolean }) => (
    <Text className={`font-strong text-caption ${focused ? "text-text" : "text-text-muted"}`}>{title}</Text>
  ),
  tabBarIcon: ({ focused }: { focused: boolean }) => (
    <View className={`h-8 w-16 items-center justify-center rounded-full ${focused ? "bg-tonal" : ""}`}>
      <Icon name={icon} color={colors[focused ? "on-tonal" : "text-muted"]} />
    </View>
  ),
});

/** @public Consumed by expo-router. The three tabs. While a Session is unfinished, Train opens on it. */
export default function TabsLayout() {
  const api = useAppData();
  const router = useRouter();
  const pathname = usePathname();
  const { bottom } = useSafeAreaInsets();
  // Read once, as the app opens on Train: from then on coming back to the tab brings the Session back, and Back leaves it.
  const [takeOver] = useState(() => (pathname === "/" ? api.getUnfinishedSession()?.id : undefined));
  const taken = useRef(false);
  useEffect(() => {
    if (takeOver === undefined || taken.current) return;
    taken.current = true;
    router.push(liveSessionHref(takeOver));
  }, [takeOver, router]);

  // The tab last shown, as the app opened and then as the tab navigator says.
  const openedOn = (useSegments() as string[])[1];
  const shownTab = useRef<string | undefined>(openedOn);
  /** Puts the unfinished Session on top of Train: its screen there, with what was typed into it, else a new one. */
  const showSession = (id: string, train: Route | undefined) => {
    if (train?.state?.routes.some((r) => r.name === LIVE_SESSION_ROUTE)) router.dismissTo(liveSessionHref(id));
    else router.push(liveSessionHref(id));
  };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // The keyboard is drawn over the app, and each screen ends above it: the bar would leave a gap there.
        tabBarHideOnKeyboard: true,
        tabBarStyle: { height: TAB_BAR_HEIGHT + bottom, paddingTop: 8, backgroundColor: colors.surface, borderTopWidth: 0, elevation: 0 },
        tabBarIconStyle: { height: 32, width: 64 },
      }}
      // Every tab's: the navigator tells a screen's own listeners only of the tab on show.
      screenListeners={({ navigation }) => ({
        // Coming to Train from another tab, by its tab or by Back. A screen over the tabs changes no tab, so it moves nothing.
        state: () => {
          const { routes, index }: { routes: Route[]; index: number } = navigation.getState();
          const shown = routes[index];
          const from = shownTab.current;
          shownTab.current = shown?.name;
          if (from === shown?.name || shown?.name !== "(train)") return;
          const unfinished = api.getUnfinishedSession();
          if (unfinished) showSession(unfinished.id, shown);
        },
      })}
    >
      <Tabs.Screen
        name="(train)"
        options={tab("Train", "dumbbell", "tab-train")}
        listeners={({ navigation }) => ({
          // Pressing the tab while on it: coming from another tab is the state listener's.
          tabPress: (event) => {
            const unfinished = api.getUnfinishedSession();
            if (!unfinished || !navigation.isFocused()) return;
            event.preventDefault();
            const tabs: Route[] = navigation.getState().routes;
            showSession(
              unfinished.id,
              tabs.find((t) => t.name === "(train)"),
            );
          },
        })}
      />
      <Tabs.Screen name="(body)" options={tab("Body", "scale-bathroom", "tab-body")} />
      <Tabs.Screen name="(insights)" options={tab("Insights", "chart-bar", "tab-insights")} />
    </Tabs>
  );
}
