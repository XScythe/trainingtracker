import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { BackHandler, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../AppDataProvider";
import { SessionScreen } from "../SessionScreen";
import { RoundButton } from "../ui/RoundButton";
import { SectionHeader } from "../ui/SectionHeader";
import { Player } from "./Player";
import { sessionStoreOf } from "./sessionStore";

/**
 * The live Session: the player, and over it the whole plan while that is open. Back closes the plan first, then the Session, which
 * leads to where it was opened: `from` is the tab whose mini player was pressed.
 */
export function LiveSession({ sessionId, from }: { sessionId: string; from?: string | undefined }) {
  const api = useAppData();
  const router = useRouter();
  const navigation = useNavigation();
  const { top } = useSafeAreaInsets();
  const [planOpen, setPlanOpen] = useState(false);
  const [discarded, setDiscarded] = useState(false);
  // History is edited only where this screen is not beneath, so what it says is read once, as the screen opens.
  useState(() => sessionStoreOf(api).reread());
  // An Exercise was added or swapped on a screen of its own.
  useFocusEffect(useCallback(() => sessionStoreOf(api).saved(), [api]));
  const minimise = () => {
    if (router.canGoBack()) router.back();
    else router.dismissTo("/");
    // The Session is in Train's stack; its tabs are the navigator above.
    if (from) (navigation.getParent() as { navigate: (tab: string) => void } | undefined)?.navigate(from);
  };
  const discard = () => {
    // Nothing is left to draw while the screen goes.
    setDiscarded(true);
    api.discardSession(sessionId);
    sessionStoreOf(api).closed();
    // Only this screen: a form with changes under it would hold up going past it.
    if (router.canGoBack()) router.back();
    else router.dismissTo("/");
  };
  const back = useEffectEvent(() => {
    if (!navigation.isFocused()) return false;
    if (planOpen) setPlanOpen(false);
    else minimise();
    return true;
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => back());
    return () => subscription.remove();
  }, []);

  if (discarded) return <View className="flex-1 bg-bg" />;
  if (!planOpen) {
    return <Player sessionId={sessionId} onPlan={() => setPlanOpen(true)} onMinimise={minimise} onDiscard={discard} />;
  }
  return (
    <View style={{ paddingTop: top }} className="flex-1 bg-tonal">
      <View className="flex-row items-center gap-3 px-4 py-2">
        <View className="flex-1">
          <SectionHeader variant="title" title={api.getSession(sessionId)!.title} />
        </View>
        <RoundButton icon="close" accessibilityLabel="Close plan" onPress={() => setPlanOpen(false)} />
      </View>
      <SessionScreen sessionId={sessionId} onPlay={() => setPlanOpen(false)} onDiscard={discard} />
    </View>
  );
}
