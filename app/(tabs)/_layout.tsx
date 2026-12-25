import { usePathname, useRouter } from "expo-router";
import { BottomTabBar, Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../../src/components/AppDataProvider";
import { liveSessionHref } from "../../src/components/liveSession";
import { MiniPlayer } from "../../src/components/session/MiniPlayer";
import { Icon, type IconName } from "../../src/components/ui/Icon";
import { colors } from "../../src/theme";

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

/** The live Session and the screens that change it fill the screen; its start and its report are screens of Train. */
const fillsScreen = (pathname: string) =>
  /^\/sessions\/[^/]+(\/(add-exercise|add-cardio|swap))?$/.test(pathname) && pathname !== "/sessions/start";

function SessionTabBar(props: BottomTabBarProps) {
  if (fillsScreen(usePathname())) return null;
  return (
    <>
      <MiniPlayer />
      <BottomTabBar {...props} />
    </>
  );
}
const tabBar = (props: BottomTabBarProps) => <SessionTabBar {...props} />;

/**
 * @public Consumed by expo-router. The three tabs, with the live Session as a mini player above them. The app opens on a Session
 * that is unfinished; from then on it is left and gone back to like a song.
 */
export default function TabsLayout() {
  const api = useAppData();
  const router = useRouter();
  const pathname = usePathname();
  const { bottom } = useSafeAreaInsets();
  const [takeOver] = useState(() => (pathname === "/" ? api.getUnfinishedSession()?.id : undefined));
  const taken = useRef(false);
  useEffect(() => {
    if (takeOver === undefined || taken.current) return;
    taken.current = true;
    router.push(liveSessionHref(takeOver));
  }, [takeOver, router]);

  return (
    <Tabs
      tabBar={tabBar}
      screenOptions={{
        headerShown: false,
        // The keyboard is drawn over the app, and each screen ends above it: the bar would leave a gap there.
        tabBarHideOnKeyboard: true,
        tabBarStyle: { height: TAB_BAR_HEIGHT + bottom, paddingTop: 8, backgroundColor: colors.surface, borderTopWidth: 0, elevation: 0 },
        tabBarIconStyle: { height: 32, width: 64 },
      }}
    >
      <Tabs.Screen name="(train)" options={tab("Train", "dumbbell", "tab-train")} />
      <Tabs.Screen name="(body)" options={tab("Body", "scale-bathroom", "tab-body")} />
      <Tabs.Screen name="(insights)" options={tab("Insights", "chart-bar", "tab-insights")} />
    </Tabs>
  );
}
