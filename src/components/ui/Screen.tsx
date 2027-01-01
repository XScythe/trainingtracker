import { createContext, use, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { Animated, FlatList, ScrollView, View, type FlatListProps } from "react-native";
import { SafeAreaInsetsContext, SafeAreaView } from "react-native-safe-area-context";
import { colors } from "../../theme";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { barsGone, useBarsOnScroll } from "./bars";
import { useBarSpace } from "./barSpace";
import { useFrame } from "./ScreenFrame";

const PADDING = 16;
/** The light at the top of every screen, which glass shows itself against: the accent nearly put out, gone by a third of the way down. */
const LIGHT = { height: 280, backgroundImage: `linear-gradient(to bottom, ${colors.tonal}, ${colors.bg})` };
/** Before the system has told its own. */
const NO_INSETS = { top: 0, bottom: 0 };
/** A footer of one large button, in dp, until it is measured. */
const FOOTER_HEIGHT = 100;

/** What the bars and the footer cover of what scrolls, in dp; the bars stay where the screen leaves them their room. */
const Covered = createContext({ top: 0, bottom: 0, barsStay: false });

/** What scrolls: its first and last lines come clear of the bars over it, and scrolling it moves them. */
const useScrolled = () => {
  const { top, bottom, barsStay } = use(Covered);
  const onScroll = useBarsOnScroll(useFrame()?.onOver, barsStay);
  return {
    onScroll,
    scrollEventThrottle: 32,
    keyboardShouldPersistTaps: "handled",
    contentContainerStyle: { paddingTop: top + PADDING, paddingBottom: bottom + PADDING },
    scrollIndicatorInsets: { top, bottom },
  } as const;
};

function Scrolled({ children, scrollRef }: { children: ReactNode; scrollRef: Ref<ComponentRef<typeof ScrollView>> | undefined }) {
  return (
    <ScrollView ref={scrollRef} testID="screen-body" className="flex-1" contentContainerClassName="gap-4 px-4" {...useScrolled()}>
      {children}
    </ScrollView>
  );
}

/** A list too long to draw at once, which fills a `Screen` with `scroll={false}`. What goes above its rows is its `ListHeaderComponent`. */
export function ScreenList<Item>(props: FlatListProps<Item> & { ref?: Ref<FlatList<Item>> }) {
  return <FlatList className="flex-1" contentContainerClassName="px-4" {...useScrolled()} {...props} />;
}

/**
 * A screen's root: dark background, and the footer (the primary action) pinned at the bottom, in thumb reach.
 * What scrolls goes on under the header, the footer and the tab bar, which leave as it is read on. `header` stays above what scrolls,
 * while the keyboard leaves room for it, or with `headerStays` always, as a search field must; with one, what scrolls is worked in rather than read, and ends above the footer. `scroll={false}` for a `ScreenList`; `topInset` when there is no navigation header.
 *
 * Android draws the keyboard over the app without resizing it, so the screen ends above the open keyboard: the footer
 * stays in reach and what scrolls can be scrolled above it. Nothing then covers what scrolls, so that no field is typed into unseen.
 *
 * `scrollRef` is for a screen that is asked for its top while it keeps its scroll offset, as a tab does.
 */
export function Screen({
  children,
  header,
  headerStays = false,
  footer,
  scroll = true,
  topInset = false,
  scrollRef,
}: {
  children: ReactNode;
  header?: ReactNode;
  headerStays?: boolean;
  footer?: ReactNode;
  scroll?: boolean;
  topInset?: boolean;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  const keyboardHeight = useKeyboardHeight();
  const insets = use(SafeAreaInsetsContext) ?? NO_INSETS;
  const bar = useBarSpace();
  const top = useFrame()?.top ?? (topInset ? insets.top : 0);
  const below = bar?.covered ?? insets.bottom;
  const [footerHeight, setFooterHeight] = useState(FOOTER_HEIGHT);
  const typing = keyboardHeight > 0;
  const inFlow = typing || Boolean(header);
  const covered = { barsStay: inFlow, top: inFlow ? 0 : top, bottom: footer ? (inFlow ? 0 : footerHeight) : typing ? 0 : below };
  return (
    <SafeAreaView
      testID="screen"
      edges={["right", "left"]}
      // The keyboard's height is measured from above the bottom inset.
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        paddingTop: inFlow ? top : 0,
        paddingBottom: typing ? keyboardHeight + insets.bottom : 0,
      }}
    >
      <View pointerEvents="none" style={LIGHT} className="absolute inset-x-0 top-0" />
      {(!typing || headerStays) && header}
      <Covered value={covered}>
        {scroll ? (
          <Scrolled scrollRef={scrollRef}>{children}</Scrolled>
        ) : (
          <View testID="screen-body" className="flex-1">
            {children}
          </View>
        )}
      </Covered>
      {footer && (
        <Animated.View
          pointerEvents="box-none"
          onLayout={({ nativeEvent }) => !inFlow && setFooterHeight(nativeEvent.layout.height)}
          style={
            inFlow
              ? { paddingBottom: typing ? 0 : below }
              : {
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: 0,
                  paddingBottom: below,
                  backgroundImage: `linear-gradient(to bottom, ${colors.bg}00, ${colors.bg} 24px)`,
                  transform: [{ translateY: barsGone.interpolate({ inputRange: [0, 1], outputRange: [0, bar?.slides ?? 0] }) }],
                }
          }
        >
          <View testID="screen-footer" className={`gap-2 px-4 pb-3 ${inFlow ? "pt-2" : "pt-6"}`}>
            {footer}
          </View>
        </Animated.View>
      )}
    </SafeAreaView>
  );
}
