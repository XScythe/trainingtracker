import { useNavigation, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { BackHandler, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../AppDataProvider";
import { SessionScreen } from "../SessionScreen";
import { RoundButton } from "../ui/RoundButton";
import { SectionHeader } from "../ui/SectionHeader";
import { Player } from "./Player";
import { sessionStoreOf } from "./sessionStore";

/** The live Session: the player, and over it the whole plan while that is open. Back closes the plan first, then the Session. */
export function LiveSession({ sessionId }: { sessionId: string }) {
  const api = useAppData();
  const router = useRouter();
  const navigation = useNavigation();
  const { top } = useSafeAreaInsets();
  const [planOpen, setPlanOpen] = useState(false);
  // History is edited only where this screen is not beneath, so what it says is read once, as the screen opens.
  useState(() => sessionStoreOf(api).reread());
  useEffect(() => {
    if (!planOpen) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!navigation.isFocused()) return false;
      setPlanOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [planOpen, navigation]);

  if (!planOpen) {
    return (
      <Player
        sessionId={sessionId}
        onPlan={() => setPlanOpen(true)}
        onMinimise={() => (router.canGoBack() ? router.back() : router.dismissTo("/"))}
      />
    );
  }
  return (
    <View style={{ paddingTop: top }} className="flex-1 bg-bg">
      <View className="flex-row items-center gap-3 px-4 py-2">
        <View className="flex-1">
          <SectionHeader variant="title" title={api.getSession(sessionId)!.title} />
        </View>
        <RoundButton icon="close" accessibilityLabel="Close plan" onPress={() => setPlanOpen(false)} />
      </View>
      <SessionScreen sessionId={sessionId} onPlay={() => setPlanOpen(false)} />
    </View>
  );
}
