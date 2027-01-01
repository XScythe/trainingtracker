import { NavigationContext, usePreventRemove, useRoute } from "expo-router/react-navigation";
import { use, useState, type RefObject } from "react";
import { Text } from "react-native";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";

interface Leaving {
  unsaved: boolean;
  /** True from the moment the changes are saved, for the way out that follows. */
  saved: RefObject<boolean>;
}

/** Asks before a screen is left with changes that were not saved. Outside the navigator, as in onboarding, there is no way out to guard. */
export const LeaveGuard = (props: Leaving) => use(NavigationContext) && <Guard {...props} />;

function Guard({ unsaved, saved }: Leaving) {
  const navigation = use(NavigationContext)!;
  const route = useRoute();
  // Goes the way that was held up. Sending the action again would only be held up again, without end.
  const [goOn, setGoOn] = useState<(() => void) | null>(null);
  const [released, setReleased] = useState(false);
  const release = (go: () => void) => {
    setReleased(true);
    go();
  };
  usePreventRemove(unsaved && !released, ({ repeat }) => {
    if (saved.current) return release(repeat);
    // The first way held up is the one gone after Discard: uncovering a second editor is held up by the one over it.
    setGoOn((first: (() => void) | null) => first ?? repeat);
    // Held up from under other screens or from another tab, by going back to the live Session: the question is asked where it can be
    // answered, with the draft behind it. Popping to itself closes only what is over this screen.
    const stack = navigation.getState();
    if (stack && stack.routes[stack.index ?? 0]?.key !== route.key)
      navigation.dispatch({ type: "POP_TO", payload: { name: route.name, params: route.params }, source: route.key, target: stack.key });
    const tab = navigation.getParent() as { isFocused: () => boolean; navigate: (name: string) => void } | undefined;
    if (tab && !tab.isFocused()) tab.navigate("(train)");
  });
  if (!goOn || released) return null;
  const stay = () => setGoOn(null);
  return (
    <BottomSheet title="Discard changes?" onClose={stay}>
      <Text className="font-body text-body text-text-muted">What you changed here is not saved.</Text>
      <Button label="Keep editing" onPress={stay} />
      <Button variant="danger" label="Discard changes" onPress={() => release(goOn)} />
    </BottomSheet>
  );
}
