import { act, fireEvent } from "@testing-library/react-native";
import { forwardRef, useSyncExternalStore } from "react";

/**
 * Models Android's soft keyboard for screen tests. Typing opens it; while it is open, a scroll view
 * that does not set `keyboardShouldPersistTaps` to "handled" or "always" swallows taps on its
 * children (on a phone the first tap only dismisses the keyboard).
 */
let open = false;
const listeners = new Set<() => void>();
const setKeyboard = (next: boolean) => {
  open = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const typeWithKeyboardOpen = async (input: Parameters<typeof fireEvent.changeText>[0], text: string) => {
  await act(() => setKeyboard(true));
  await fireEvent.changeText(input, text);
};

export const closeKeyboard = async () => act(() => setKeyboard(false));

/** Factory for `jest.mock("react-native/Libraries/Components/ScrollView/ScrollView", ...)`. FlatList renders through it too. */
export function keyboardAwareScrollViewModule() {
  const Base = jest.requireActual("@react-native/jest-preset/jest/mocks/ScrollView").default;
  const View = jest.requireActual("react-native/Libraries/Components/View/View").default;
  const KeyboardAwareScrollView = forwardRef<unknown, { keyboardShouldPersistTaps?: string }>((props, ref) => {
    const keyboardOpen = useSyncExternalStore(subscribe, () => open);
    const persists = props.keyboardShouldPersistTaps === "handled" || props.keyboardShouldPersistTaps === "always";
    const scrollView = <Base ref={ref} {...props} />;
    return keyboardOpen && !persists ? <View pointerEvents="none">{scrollView}</View> : scrollView;
  });
  return { __esModule: true, default: Object.assign(KeyboardAwareScrollView, { Context: Base.Context }) };
}
