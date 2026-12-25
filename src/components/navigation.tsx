import type { ComponentProps, ReactNode } from "react";
import type { Stack } from "expo-router";
import { useNavigationState } from "expo-router/react-navigation";
import { ScreenFrame } from "./ui/ScreenFrame";

type StackProps = ComponentProps<typeof Stack>;

/** The frame of the route `routeKey`, whose way back is there when another screen of its stack is beneath it. */
function RouteFrame({
  routeKey,
  goBack,
  ...frame
}: Omit<ComponentProps<typeof ScreenFrame>, "onBack"> & { routeKey: string; goBack: () => void }) {
  const isFirst = useNavigationState((state) => state.routes[0]?.key === routeKey);
  return <ScreenFrame {...frame} onBack={isFirst ? null : goBack} />;
}

/**
 * What stands at the end of a screen's header, for its `headerRight`. The system's header, though hidden, asks for it as well, telling
 * whether there is a way back: it gets nothing, so that no button is on the screen twice.
 */
export const headerActions =
  (draw: () => ReactNode) =>
  ({ canGoBack }: { canGoBack?: boolean }) =>
    canGoBack === undefined ? draw() : null;

/** What every stack shares: each screen in a frame with the app's own header, and none of the system's. A route's title is set by the layout that holds it. */
export const glassStack = {
  screenOptions: { header: () => null, headerTransparent: true },
  screenLayout: ({ options, navigation, route, children }) =>
    options.headerShown === false ? (
      children
    ) : (
      <RouteFrame routeKey={route.key} title={options.title ?? ""} actions={options.headerRight?.({})} goBack={navigation.goBack}>
        {children}
      </RouteFrame>
    ),
} satisfies Pick<StackProps, "screenOptions" | "screenLayout">;
