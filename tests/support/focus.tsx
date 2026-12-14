import { createElement, useImperativeHandle, type Ref } from "react";
import { fireEvent, screen } from "@testing-library/react-native";

/** One time the app gave a field the focus, and whether Android opens the keyboard for it. */
interface Focus {
  field: string;
  opensKeyboard: boolean;
}

/** Every focus the app has given, oldest first. */
export const focuses: Focus[] = [];

/** What the user types now, on the keyboard of the field that has the focus. */
export const typeOnKeyboard = async (text: string) => {
  const last = focuses.at(-1);
  if (!last) throw new Error("no field has the focus");
  await fireEvent.changeText(screen.getByLabelText(last.field), text);
};

type Props = {
  ref?: Ref<unknown>;
  accessibilityLabel?: string;
  showSoftInputOnFocus?: boolean;
  onFocus?: () => void;
};

/** React Native's TextInput as far as focus goes, which the preset's mock leaves out: `focus()` focuses the field. */
function FocusableTextInput({ ref, ...props }: Props) {
  useImperativeHandle(ref, () => ({
    focus: () => {
      focuses.push({ field: String(props.accessibilityLabel), opensKeyboard: props.showSoftInputOnFocus !== false });
      props.onFocus?.();
    },
  }));
  return createElement("TextInput", props);
}

export const focusableTextInput = () => ({ __esModule: true, default: FocusableTextInput });
