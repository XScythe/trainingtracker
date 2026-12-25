import { usePathname, useRouter } from "expo-router";
import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../../src/components/AppDataProvider";
import { liveSessionHref } from "../../src/components/liveSession";
import { MiniPlayer } from "../../src/components/session/MiniPlayer";
import { BarSpace, useBarSpace } from "../../src/components/ui/barSpace";
import { TAB_BAR_SLIDE, TabBar, type Tab } from "../../src/components/ui/TabBar";

const TABS = {
  "(train)": { title: "Train", icon: "dumbbell", testID: "tab-train" },
  "(body)": { title: "Body", icon: "scale-bathroom", testID: "tab-body" },
  "(insights)": { title: "Insights", icon: "chart-bar", testID: "tab-insights" },
} satisfies Record<string, Tab>;

/** The live Session and the screens that change it fill the screen; its start and its report are screens of Train. */
const fillsScreen = (pathname: string) =>
  /^\/sessions\/[^/]+(\/(add-exercise|add-cardio|swap))?$/.test(pathname) && pathname !== "/sessions/start";

function SessionTabBar(props: BottomTabBarProps) {
  const space = useBarSpace();
  return space && <TabBar {...props} tabs={TABS} above={<MiniPlayer />} onCovered={space.onCovered} />;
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
  const filled = fillsScreen(pathname);
  const [covered, setCovered] = useState(TAB_BAR_SLIDE + 8 + bottom);
  const space = useMemo(() => (filled ? null : { covered, slides: TAB_BAR_SLIDE, onCovered: setCovered }), [filled, covered]);
  const [takeOver] = useState(() => (pathname === "/" ? api.getUnfinishedSession()?.id : undefined));
  const taken = useRef(false);
  useEffect(() => {
    if (takeOver === undefined || taken.current) return;
    taken.current = true;
    router.push(liveSessionHref(takeOver));
  }, [takeOver, router]);

  return (
    <BarSpace value={space}>
      <Tabs tabBar={tabBar} screenOptions={{ headerShown: false }}>
        {Object.entries(TABS).map(([name, { title }]) => (
          <Tabs.Screen key={name} name={name} options={{ title }} />
        ))}
      </Tabs>
    </BarSpace>
  );
}
